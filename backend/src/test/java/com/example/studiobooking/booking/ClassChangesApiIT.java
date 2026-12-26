package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import com.example.studiobooking.support.TestPrincipals;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** Capacity changes (US-30), cancelling a class (US-31) and the delete refusal (AC-14.2), through the whole API. */
@IntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class ClassChangesApiIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    EntityManagerFactory entityManagers;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID cara;

    @BeforeEach
    void people() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
    }

    private UUID wheel(int capacity, int booked) {
        var id = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", capacity);
        tx.executeWithoutResult(status -> classes.book(id, booked));
        return id;
    }

    @Test
    @DisplayName("AC-30.1 raising 8 to 10 gives Ana and Ben their seats, emails them and leaves Cara first")
    void should_fillNewSeatsFromTheWaitlist() {
        var id = wheel(8, 8);
        app.join(ana, id);
        app.join(ben, id);
        var carasEntry = app.join(cara, id).json().get("id").asString();

        var answer = app.resize(mira, id, 10);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("confirmedCount").asInt()).isEqualTo(10);
        assertThat(answer.json().get("waitingCount").asInt()).isEqualTo(1);
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("ben@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("cara@example.com")).isEmpty();
        assertThat(app.entry(cara, carasEntry).json().get("position").asInt()).isEqualTo(1);
        app.assertSeats(id, 10);
    }

    @ParameterizedTest
    @CsvSource({"-1, 1", "0, 0", "1, 0"})
    @DisplayName("AC-28.9 AC-30.1 new seats go to the waitlist up to the cut-off, not from it")
    void should_promoteOnARaiseOnlyBeforeTheCutoff(int secondsAfter, int promoted) {
        var id = wheel(1, 1);
        app.join(ana, id);
        clock.set(studioTime("2027-01-12T16:30").toInstant().plusSeconds(secondsAfter));

        var answer = app.resize(mira, id, 2);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("confirmedCount").asInt()).isEqualTo(1 + promoted);
        assertThat(answer.json().get("waitingCount").asInt()).isEqualTo(1 - promoted);
        assertThat(templatesTo("ana@example.com")).hasSize(promoted);
        app.assertSeats(id, 1 + promoted);
    }

    @Test
    @DisplayName("AC-30.2 AC-30.3 below the bookings is refused with the lowest allowed; equal is saved")
    void should_keepCapacityAtLeastTheBookings() {
        var id = wheel(10, 8);

        var refused = app.resize(mira, id, 7);
        var saved = app.resize(mira, id, 8);

        assertThat(refused.status()).isEqualTo(422);
        assertThat(refused.type()).isEqualTo("capacity-below-booked");
        assertThat(refused.json().get("detail").asString()).isEqualTo("8 people are booked. Lowest allowed: 8");
        assertThat(refused.json().get("lowestAllowed").asInt()).isEqualTo(8);
        assertThat(saved.status()).as(saved.body()).isEqualTo(200);
        assertThat(saved.json().get("capacity").asInt()).isEqualTo(8);
    }

    @Test
    @DisplayName("AC-30.4 a customer's capacity change is refused and nothing changes")
    void should_refuseACustomersCapacityChange() {
        var id = wheel(8, 1);

        var answer = app.send(
                org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/staff/classes/" + id)
                        .with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant()))
                        .with(csrf())
                        .header("If-Match", "\"0\"")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content("{\"capacity\":30}"));

        assertThat(answer.status()).isEqualTo(403);
        assertThat(column(id, "capacity")).hasToString("8");
    }

    @Test
    @DisplayName("AC-31.1 cancelling ends all 10 as Cancelled by studio and emails each customer once")
    void should_cancelTheClass(CapturedOutput output) {
        var id = wheel(8, 6);
        var anasSeat = app.book(ana, id).json().get("id").asString();
        app.book(ben, id);
        app.join(cara, id);
        var dan = accounts.customer("dan@example.com", "Dan Weiss", true);
        var dansEntry = app.join(dan, id).json().get("id").asString();
        tx.executeWithoutResult(status -> jdbc.sql("delete from email_outbox").update());

        var answer = app.cancelClass(mira, id);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("classId").asString()).isEqualTo(id.toString());
        assertThat(answer.json().get("status").asString()).isEqualTo("CANCELLED");
        assertThat(answer.json().get("cancelledBookings").asInt()).isEqualTo(8);
        assertThat(answer.json().get("cancelledWaitlistEntries").asInt()).isEqualTo(2);
        assertThat(column(id, "status")).isEqualTo("CANCELLED");
        assertThat(column(id, "cancelled_by")).isEqualTo(mira);
        assertThat(column(id, "waitlist_closed_at")).isNotNull();
        assertThat(count("bookings where status = 'CANCELLED_BY_STUDIO'")).isEqualTo(8);
        assertThat(count("waitlist_entries where status = 'CANCELLED_BY_STUDIO'"))
                .isEqualTo(2);
        assertThat(count("email_outbox where template = 'CLASS_CANCELLED'")).isEqualTo(10);
        assertThat(count("(select distinct recipient_email from email_outbox) r"))
                .isEqualTo(10);
        assertThat(count("email_outbox")).isEqualTo(10);
        assertThat(app.mine(ana, anasSeat).json().get("status").asString()).isEqualTo("CANCELLED_BY_STUDIO");
        assertThat(app.entry(dan, dansEntry).json().get("status").asString()).isEqualTo("CANCELLED_BY_STUDIO");
        assertThat(app.items(ana, "scope=PAST").json().get("content")).hasSize(1);
        assertThat(app.items(ana, "scope=UPCOMING").json().get("content")).isEmpty();
        assertThat(output.getOut())
                .contains("event=class-cancelled outcome=success actor=" + mira + " class=" + id)
                .doesNotContain("ana@example.com", "Ana Ruiz");

        var again = app.cancelClass(mira, id);

        assertThat(again.status()).isEqualTo(200);
        assertThat(again.json().get("cancelledBookings").asInt()).isZero();
        assertThat(again.json().get("cancelledWaitlistEntries").asInt()).isZero();
        assertThat(count("email_outbox")).isEqualTo(10);
        app.now("2027-01-12T19:00");
        assertThat(app.cancelClass(mira, id).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-31.2 AC-04 the schedule shows it Cancelled, with no booking, waitlist, edit or cancel-again")
    void should_showACancelledClass() {
        var id = wheel(1, 1);
        app.cancelClass(mira, id);

        var listed = app.send(get("/api/v1/classes")).json().get("content").get(0);

        assertThat(listed.get("status").asString()).isEqualTo("CANCELLED");
        assertThat(listed.get("availability").asString()).isEqualTo("CANCELLED");
        assertThat(listed.get("waitlistOpen").asBoolean()).isFalse();
        assertThat(app.details(id).json().get("waitlistOpen").asBoolean()).isFalse();
        assertThat(app.book(ana, id).type()).isEqualTo("class-cancelled");
        assertThat(app.join(ana, id).type()).isEqualTo("class-cancelled");
        var edit = app.resize(mira, id, 5);
        assertThat(edit.type()).isEqualTo("class-cancelled");
    }

    @Test
    @DisplayName("FR-63 a booking or place already given up stays as it was and hears nothing")
    void should_leaveEndedOnesAlone() {
        var id = wheel(2, 1);
        var anasSeat = app.book(ana, id).json().get("id").asString();
        var bensEntry = app.join(ben, id).json().get("id").asString();
        app.leave(ben, bensEntry);
        app.cancel(ana, anasSeat);
        tx.executeWithoutResult(status -> jdbc.sql("delete from email_outbox").update());

        var answer = app.cancelClass(mira, id);

        assertThat(answer.json().get("cancelledBookings").asInt()).isEqualTo(1);
        assertThat(app.mine(ana, anasSeat).json().get("status").asString()).isEqualTo("CANCELLED_BY_CUSTOMER");
        assertThat(app.entry(ben, bensEntry).json().get("status").asString()).isEqualTo("LEFT");
        assertThat(templatesTo("ana@example.com")).isEmpty();
        assertThat(templatesTo("ben@example.com")).isEmpty();
        assertThat(app.cancel(ana, anasSeat).status()).isEqualTo(200);
    }

    @ParameterizedTest
    @CsvSource({"-1, 200", "0, 422", "1, 422", "300, 422"})
    @DisplayName("AC-31.3 a class can be cancelled until 1 s before its start, not at it or after")
    void should_stopCancellingAtTheStart(int secondsAfterStart, int status) {
        var id = wheel(8, 1);
        clock.set(studioTime("2027-01-12T18:30").toInstant().plusSeconds(secondsAfterStart));

        var answer = app.cancelClass(mira, id);

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        if (status == 422) {
            assertThat(answer.type()).isEqualTo("class-started");
            assertThat(answer.json().get("detail").asString())
                    .isEqualTo("This class has started and can’t be cancelled.");
            assertThat(column(id, "status")).isEqualTo("SCHEDULED");
            assertThat(count("email_outbox")).isZero();
        }
    }

    @Test
    @DisplayName("AC-31.4 a visitor, a customer and a request without CSRF token can't cancel; an admin can")
    void should_letOnlyStaffCancel(CapturedOutput output) {
        var id = wheel(8, 1);
        var url = "/api/v1/staff/classes/" + id + "/cancel";

        var visitor = app.send(post(url).with(csrf()));
        var customer = app.send(post(url)
                .with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant()))
                .with(csrf()));
        var noToken = app.send(post(url).with(TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant())));

        assertThat(visitor.status()).isEqualTo(401);
        assertThat(customer.status()).isEqualTo(403);
        assertThat(noToken.status()).isEqualTo(403);
        assertThat(column(id, "status")).isEqualTo("SCHEDULED");
        assertThat(output.getOut()).doesNotContain("event=class-cancelled");
        var olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        var admin = app.send(post(url)
                .with(TestPrincipals.signedInAt(olu, Role.ADMIN, clock.instant()))
                .with(csrf()));
        assertThat(admin.status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-63 a class that doesn't exist is 404")
    void should_answer404() {
        assertThat(app.cancelClass(mira, UUID.randomUUID()).status()).isEqualTo(404);
        assertThat(app.cancelClass(mira, "not-a-uuid").status()).isEqualTo(404);
    }

    @Test
    @DisplayName("AC-14.2 a class that had a booking is not deleted; the refusal says to cancel it, and that works")
    void should_offerToCancelInsteadOfDeleting() {
        var id = wheel(8, 0);
        var seat = app.book(ana, id).json().get("id").asString();
        app.cancel(ana, seat);

        var refused = app.remove(mira, id);

        assertThat(refused.status()).isEqualTo(422);
        assertThat(refused.type()).isEqualTo("class-has-history");
        assertThat(refused.json().get("detail").asString())
                .isEqualTo("This class has had bookings, so it can’t be deleted. Cancel it instead.");
        assertThat(app.cancelClass(mira, id).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("NFR-01 cancelling a class reads the same however many hold a seat or a place")
    void should_readTheSameForAnyNumber() {
        var small = wheel(1, 1);
        tx.executeWithoutResult(status -> classes.waiting(small, 1));
        var large = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 12);
        tx.executeWithoutResult(status -> {
            classes.book(large, 12);
            classes.waiting(large, 8);
        });

        var two = statements(() -> app.cancelClass(mira, small));
        var twenty = statements(() -> app.cancelClass(mira, large));

        assertThat(twenty).isEqualTo(two);
        assertThat(count("email_outbox")).isEqualTo(22);
    }

    private long statements(Supplier<BookingFixture.Answer> request) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        var answer = request.get();
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return statistics.getPrepareStatementCount();
    }

    private Object column(UUID classId, String column) {
        return tx.execute(status -> jdbc.sql("select " + column + " from classes where id = :id")
                .param("id", classId)
                .query()
                .singleRow()
                .get(column));
    }

    private long count(String from) {
        return tx.execute(status ->
                jdbc.sql("select count(*) from " + from).query(Long.class).single());
    }

    private List<String> templatesTo(String email) {
        return outbox.rowsTo(email).stream()
                .map(mail -> (String) mail.get("template"))
                .toList();
    }
}
