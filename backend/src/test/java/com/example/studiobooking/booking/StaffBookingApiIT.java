package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** US-24 (FR-72, FR-47): staff book a seat or a place for a customer, by the customer's own rules. */
@IntegrationTest
class StaffBookingApiIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID pots;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 2);
    }

    private List<String> emails(String address) {
        return tx.execute(
                status -> jdbc.sql("select template || ' ' || status from email_outbox where recipient_email = :email"
                                + " order by created_at, id")
                        .param("email", address)
                        .query(String.class)
                        .list());
    }

    private String one(String sql) {
        return tx.execute(status -> jdbc.sql(sql).query(String.class).single());
    }

    @Test
    @DisplayName("AC-24.1 the booking is Ana's, stored as made by Mira, with the usual email and one security line")
    void should_bookForACustomer() {
        var security = (Logger) LoggerFactory.getLogger("security");
        var lines = new ListAppender<ILoggingEvent>();
        lines.start();
        security.addAppender(lines);
        BookingFixture.Answer answer;
        try {
            answer = app.bookFor(mira, pots, ana);
        } finally {
            security.detachAppender(lines);
        }

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        var booking = answer.json();
        assertThat(answer.location())
                .endsWith("/classes/" + pots + "/bookings/" + booking.get("id").asString());
        assertThat(booking.get("status").asString()).isEqualTo("CONFIRMED");
        assertThat(booking.get("source").asString()).isEqualTo("STAFF");
        assertThat(booking.get("customer").get("email").asString()).isEqualTo("ana@example.com");
        assertThat(booking.get("cancelBy").asString()).isEqualTo("2027-01-15T15:00:00Z");
        assertThat(emails("ana@example.com")).containsExactly("BOOKING_CONFIRMED PENDING");
        assertThat(one("select created_by::text from bookings")).isEqualTo(mira.toString());
        // RULE-17: a booking made for somebody is their activity.
        assertThat(one("select (last_booking_at is not null)::text from accounts where id = '" + ana + "'"))
                .isEqualTo("true");
        assertThat(lines.list)
                .extracting(ILoggingEvent::getFormattedMessage)
                .containsExactly("event=booked-for-customer outcome=success actor=" + mira + " account=" + ana);
        // And it is hers as any other: she sees it and can cancel it.
        assertThat(app.cancel(ana, booking.get("id").asString()).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("OI-P7 staff cancelling a customer's booking is one security line, and a repeat adds none")
    void should_logAStaffCancellation() {
        var booking = app.book(ana, pots).json().get("id").asString();
        var security = (Logger) LoggerFactory.getLogger("security");
        var lines = new ListAppender<ILoggingEvent>();
        lines.start();
        security.addAppender(lines);
        try {
            assertThat(app.cancelFor(mira, booking).status()).isEqualTo(200);
            assertThat(app.cancelFor(mira, booking).status()).isEqualTo(200);
        } finally {
            security.detachAppender(lines);
        }

        assertThat(lines.list)
                .extracting(ILoggingEvent::getFormattedMessage)
                .containsExactly("event=cancelled-for-customer outcome=success actor=" + mira + " account=" + ana);
    }

    @Test
    @DisplayName("AC-24.2 a full class: Ana is last on the waitlist, sees it, and a freed seat promotes her")
    void should_addToTheWaitlist() {
        tx.executeWithoutResult(status -> classes.book(pots, 2));
        tx.executeWithoutResult(status -> classes.waiting(pots, 2));

        var answer = app.waitlistFor(mira, pots, ana);

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        var entry = answer.json();
        assertThat(entry.get("position").asInt()).isEqualTo(3);
        assertThat(entry.get("source").asString()).isEqualTo("STAFF");
        assertThat(entry.get("customer").get("name").asString()).isEqualTo("Ana Ruiz");
        assertThat(answer.location())
                .endsWith("/waitlist-entries/" + entry.get("entryId").asString());
        assertThat(app.state(ana, pots)
                        .json()
                        .get("waitlistEntry")
                        .get("position")
                        .asInt())
                .isEqualTo(3);
        assertThat(one("select created_by::text from waitlist_entries where customer_id = '" + ana + "'"))
                .isEqualTo(mira.toString());
        assertThat(one("select (last_booking_at is null)::text from accounts where id = '" + ana + "'"))
                .isEqualTo("true");
        assertThat(emails("ana@example.com")).isEmpty();

        // Two seats more: the two ahead of her; one more: Ana.
        assertThat(app.resize(mira, pots, 5).status()).isEqualTo(200);
        assertThat(emails("ana@example.com")).containsExactly("SEAT_PROMOTED PENDING");
    }

    @Test
    @DisplayName("AC-24.4 and the other refusals carry the customer's name; nothing is stored or sent")
    void should_refuseByName() {
        var first = app.bookFor(mira, pots, ana).json().get("id").asString();

        var again = app.bookFor(mira, pots, ana);

        assertThat(again.status()).isEqualTo(409);
        assertThat(again.type()).isEqualTo("already-booked");
        assertThat(again.json().get("detail").asString()).isEqualTo("Ana Ruiz is already booked for this class.");
        assertThat(again.json().get("existingId").asString()).isEqualTo(first);
        assertThat(app.waitlistFor(mira, pots, ana).type()).isEqualTo("already-booked");
        var seatsFree = app.waitlistFor(mira, pots, ben);
        assertThat(seatsFree.type()).isEqualTo("seats-available");

        tx.executeWithoutResult(status -> classes.book(pots, 1));
        var full = app.bookFor(mira, pots, ben);
        assertThat(full.type()).isEqualTo("class-full");
        assertThat(full.json().get("waitlistOpen").asBoolean()).isTrue();
        assertThat(app.waitlistFor(mira, pots, ben).status()).isEqualTo(201);
        var waiting = app.waitlistFor(mira, pots, ben);
        assertThat(waiting.json().get("detail").asString())
                .isEqualTo("Ben Okafor is already on the waitlist for this class.");
        assertThat(app.bookFor(mira, pots, ben).type()).isEqualTo("already-waiting");
        assertThat(emails("ana@example.com")).containsExactly("BOOKING_CONFIRMED PENDING");
        assertThat(emails("ben@example.com")).isEmpty();
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"unknown", "unconfirmed", "staff"})
    @DisplayName("FR-72 only an Active customer: any other id is customer-not-active, with nothing stored")
    void should_refuseWhoIsNotAnActiveCustomer(String who) {
        var id = switch (who) {
            case "unknown" -> UUID.randomUUID();
            case "unconfirmed" -> accounts.customer("eve@example.com", "Eve Novak", false);
            default -> mira;
        };

        var book = app.bookFor(mira, pots, id);
        tx.executeWithoutResult(status -> classes.book(pots, 2));
        var join = app.waitlistFor(mira, pots, id);

        for (var answer : List.of(book, join)) {
            assertThat(answer.status()).as(answer.body()).isEqualTo(422);
            assertThat(answer.type()).isEqualTo("customer-not-active");
            assertThat(answer.body()).doesNotContain("Eve Novak", "Mira Chen");
        }
        assertThat(one("select count(*)::text from waitlist_entries")).isEqualTo("0");
        assertThat(one("select count(*)::text from bookings")).isEqualTo("2");
    }

    @Test
    @DisplayName("FR-72 bodies and classes: 400 for a bad or unknown property, 404 for no such class")
    void should_refuseOddRequests() {
        assertThat(app.bookFor(mira, UUID.randomUUID(), ana).status()).isEqualTo(404);
        assertThat(app.waitlistFor(mira, "pots", ana).status()).isEqualTo(404);
        assertThat(app.bookFor(mira, pots, "ana").status()).isEqualTo(400);
        assertThat(app.bookFor(mira, pots, ana + "\",\"force\":\"true").status())
                .isEqualTo(400);
        assertThat(one("select count(*)::text from bookings")).isEqualTo("0");
    }

    @ParameterizedTest(name = "at {0}: booked {1}, joined {2}")
    @CsvSource({
        "2027-01-16T07:59:59, 201, 201",
        "2027-01-16T08:00:00, 201, 422",
        "2027-01-16T09:59:59, 201, 422",
        "2027-01-16T10:00:00, 422, 422",
        "2027-01-16T10:00:01, 422, 422"
    })
    @DisplayName("FR-72 the same cut-off and start as the customer's own requests (-1/0/+1 s)")
    void should_keepTheSameTimes(String at, int booked, int joined) {
        var full = classes.scheduled(mira, "Full", "2027-01-16T10:00", 1);
        tx.executeWithoutResult(status -> classes.book(full, 1));
        app.now(at);

        var book = app.bookFor(mira, pots, ana);
        var join = app.waitlistFor(mira, full, ben);

        assertThat(book.status()).as(book.body()).isEqualTo(booked);
        assertThat(join.status()).as(join.body()).isEqualTo(joined);
        if (joined == 422) {
            assertThat(join.type()).isEqualTo(booked == 422 ? "class-started" : "waitlist-closed");
        }
    }

    @Test
    @DisplayName("FR-72 a cancelled class takes neither")
    void should_refuseACancelledClass() {
        assertThat(app.cancelClass(mira, pots).status()).isEqualTo(200);

        assertThat(app.bookFor(mira, pots, ana).type()).isEqualTo("class-cancelled");
        assertThat(app.waitlistFor(mira, pots, ana).type()).isEqualTo("class-cancelled");
    }

    @Test
    @DisplayName("FR-26 after the cut-off staff booking ends the customer's unclosed entry, as their own would")
    void should_endAnUnclosedEntry() {
        tx.executeWithoutResult(status -> classes.book(pots, 2));
        assertThat(app.join(ana, pots).status()).isEqualTo(201);
        tx.executeWithoutResult(status -> jdbc.sql("update classes set capacity = 3 where id = :id")
                .param("id", pots)
                .update());
        app.now("2027-01-16T08:30");

        assertThat(app.bookFor(mira, pots, ana).status()).isEqualTo(201);

        assertThat(one("select status || ' ' || ended_by::text from waitlist_entries"))
                .isEqualTo("NOT_PROMOTED " + mira);
    }

    @Test
    @DisplayName("RULE-07 a free seat beside waiting people goes to the queue first, then the request is judged")
    void should_serveTheQueueFirst() {
        tx.executeWithoutResult(status -> classes.book(pots, 2));
        assertThat(app.join(ben, pots).status()).isEqualTo(201);
        tx.executeWithoutResult(status -> jdbc.sql("update classes set capacity = 3 where id = :id")
                .param("id", pots)
                .update());

        var answer = app.bookFor(mira, pots, ana);

        assertThat(answer.type()).isEqualTo("class-full");
        assertThat(emails("ben@example.com")).containsExactly("SEAT_PROMOTED PENDING");
    }

    @Test
    @DisplayName("FR-53 booking again for a customer skips the unsent email that said their booking was cancelled")
    void should_skipWhatStoppedBeingTrue() {
        var first = app.bookFor(mira, pots, ana).json().get("id").asString();
        assertThat(app.cancelFor(mira, first).status()).isEqualTo(200);

        assertThat(app.bookFor(mira, pots, ana).status()).isEqualTo(201);

        assertThat(emails("ana@example.com"))
                .containsExactlyInAnyOrder(
                        "BOOKING_CONFIRMED SKIPPED", "BOOKING_CANCELLED SKIPPED", "BOOKING_CONFIRMED PENDING");
    }

    @Test
    @DisplayName("NFR-12 staff are not held to the customer's limits, and what they make does not count against it")
    void should_notLimitStaff() {
        for (int i = 0; i < 6; i++) {
            var booked = app.bookFor(mira, pots, ana);
            assertThat(booked.status()).as("booking " + i).isEqualTo(201);
            assertThat(app.cancelFor(mira, booked.json().get("id").asString()).status())
                    .isEqualTo(200);
        }
        // Her own first one of this class, after six of staff's: not refused.
        assertThat(app.book(ana, pots).status()).isEqualTo(201);
    }
}
