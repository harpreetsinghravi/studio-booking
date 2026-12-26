package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import com.example.studiobooking.support.TestPrincipals;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** AC-31.5: the roster of a cancelled class lists the people whose booking the cancellation ended, for staff only. */
@IntegrationTest
class CancelledRosterIT {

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
    private UUID cara;
    private UUID dan;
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
        cara = accounts.customer("cara@example.com", "Cara Lind", true);
        dan = accounts.customer("dan@example.com", "Dan Moss", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 3);
    }

    private void book(UUID customer) {
        assertThat(app.book(customer, pots).status()).isEqualTo(201);
        clock.set(clock.instant().plusSeconds(60));
    }

    private static List<String> names(JsonNode roster) {
        var names = new ArrayList<String>();
        roster.get("bookings")
                .forEach(row -> names.add(
                        row.get("customer").isNull()
                                ? "-"
                                : row.get("customer").get("name").asString()));
        return names;
    }

    /** Cara cancels before the class is cancelled, Dan is still waiting. */
    private void cancelledClass() {
        book(cara);
        book(ana);
        book(ben);
        assertThat(app.join(dan, pots).status()).isEqualTo(201);
        var caras = app.state(cara, pots).json().get("booking").get("id").asString();
        // Staff cancel hers, and the seat goes to Dan; then he cancels, so that two kinds of earlier end exist.
        assertThat(app.cancelFor(mira, caras).status()).isEqualTo(200);
        var dans = app.state(dan, pots).json().get("booking").get("id").asString();
        assertThat(app.cancel(dan, dans).status()).isEqualTo(200);
        assertThat(app.cancelClass(mira, pots).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-31.5 only the bookings the cancellation ended, with contact details and booking time")
    void should_listThoseCancelledWithTheClass() {
        cancelledClass();

        var answer = app.roster(mira, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        var roster = answer.json();
        assertThat(names(roster)).containsExactly("Ana Ruiz", "Ben Okafor");
        assertThat(roster.get("bookings").get(0).get("customer").get("email").asString())
                .isEqualTo("ana@example.com");
        assertThat(roster.get("bookings").get(0).get("bookedAt").asString()).isNotBlank();
        assertThat(roster.get("classInfo").get("status").asString()).isEqualTo("CANCELLED");
        assertThat(roster.get("classInfo").get("confirmedCount").asInt()).isZero();
        assertThat(roster.get("attendanceWindow").get("open").asBoolean()).isFalse();
        assertThat(answer.body()).doesNotContain("Cara Lind", "Dan Moss");
    }

    @Test
    @DisplayName("AC-31.5 a closed account is a former customer: the row stays, without a person")
    void should_keepAFormerCustomersRow() {
        cancelledClass();
        tx.executeWithoutResult(status -> jdbc.sql("update bookings set customer_id = null where customer_id = :id")
                .param("id", ben)
                .update());

        var roster = app.roster(mira, pots);

        assertThat(names(roster.json())).containsExactly("Ana Ruiz", "-");
        assertThat(roster.body()).doesNotContain("Ben Okafor", "ben@example.com");
    }

    @Test
    @DisplayName("AC-31.5 admins and teachers may read it; a customer gets 403, a visitor 401, and no names")
    void should_letOnlyStaffRead() {
        cancelledClass();
        var path = "/api/v1/staff/classes/" + pots + "/roster";

        var admin = app.send(get(path)
                .with(TestPrincipals.signedInAt(
                        accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN), Role.ADMIN, clock.instant())));
        var customer = app.send(get(path).with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant())));
        var visitor = app.send(get(path));

        assertThat(names(admin.json())).containsExactly("Ana Ruiz", "Ben Okafor");
        assertThat(customer.status()).isEqualTo(403);
        assertThat(visitor.status()).isEqualTo(401);
        assertThat(customer.body() + visitor.body()).doesNotContain("Ana Ruiz", "Ben Okafor", "example.com\",\"phone");
    }

    @Test
    @DisplayName("AC-31.5 a class cancelled while its roster is read is shown as before, never running and empty")
    void should_readTheRosterFromOneSnapshot() throws Exception {
        book(ana);
        book(ben);
        // The roster has read the class and waits to read the bookings; then the cancellation commits.
        Supplier<BookingFixture.Answer> read = () -> app.roster(mira, pots);
        var during = new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("lock table bookings in access exclusive mode")
                                .update(),
                        List.of(read),
                        () -> {
                            jdbc.sql("""
                                    update bookings set status = 'CANCELLED_BY_STUDIO', cancelled_at = booked_at
                                    where class_id = :id""").param("id", pots).update();
                            jdbc.sql("update classes set status = 'CANCELLED', cancelled_at = now() where id = :id")
                                    .param("id", pots)
                                    .update();
                        })
                .getFirst()
                .json();

        assertThat(during.get("classInfo").get("status").asString()).isEqualTo("SCHEDULED");
        assertThat(names(during)).containsExactly("Ana Ruiz", "Ben Okafor");
        var after = app.roster(mira, pots).json();
        assertThat(after.get("classInfo").get("status").asString()).isEqualTo("CANCELLED");
        assertThat(names(after)).containsExactly("Ana Ruiz", "Ben Okafor");
    }

    @Test
    @DisplayName("FR-67 a running class still lists its Confirmed bookings only")
    void should_leaveARunningClassAsItWas() {
        book(cara);
        book(ana);
        var caras = app.state(cara, pots).json().get("booking").get("id").asString();
        assertThat(app.cancel(cara, caras).status()).isEqualTo(200);

        assertThat(names(app.roster(mira, pots).json())).containsExactly("Ana Ruiz");
    }
}
