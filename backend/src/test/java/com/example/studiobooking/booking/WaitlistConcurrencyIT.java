package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Waitlist commands that meet on one class, most in an order the test forces (ADR-001). What each proves about the
 * class lock differs. With the lock taken out, a join against a cancellation (both orders), the double join and the
 * two joiners fail: the rule answers differently or RULE-07 breaks. The leaver already promoted fails only in some
 * runs, depending on which side PostgreSQL then stops as a deadlock. Two cancellations with two waiting, a leaver
 * ahead of a cancellation, and a capacity increase beside a cancellation and a join check the outcome only: they pass
 * without it, since the counter triggers lock the class row too.
 */
@IntegrationTest
class WaitlistConcurrencyIT {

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

    private BookingFixture app;
    private UUID ana;
    private UUID ben;
    private UUID cara;
    private UUID dan;
    private UUID mira;
    private UUID pots;
    private UUID carasBooking;
    private UUID dansBooking;

    /** Two seats, Cara's and Dan's; nobody waiting. */
    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        dan = accounts.customer("dan@example.com", "Dan Weiss", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 2);
        carasBooking = tx.execute(status -> classes.booking(pots, cara));
        dansBooking = tx.execute(status -> classes.booking(pots, dan));
    }

    private UUID waiting(UUID customer) {
        return tx.execute(status -> classes.entry(pots, customer));
    }

    private List<BookingFixture.Answer> queued(
            Supplier<BookingFixture.Answer> first, Supplier<BookingFixture.Answer> second) throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(first, second));
    }

    /** RULE-07 and the counters, from the rows. */
    private String seats() {
        return tx.execute(
                status -> jdbc.sql("""
                        select concat_ws(' ', confirmed_count, waiting_count,
                               (select count(*) from bookings b where b.class_id = c.id and b.status = 'CONFIRMED'),
                               (select count(*) from waitlist_entries w
                                where w.class_id = c.id and w.status = 'WAITING'))
                        from classes c where c.id = :id""").param("id", pots).query(String.class).single());
    }

    @Test
    @DisplayName("RULE-07 a cancellation just before a join: the join finds a free seat, so nobody waits beside one")
    void should_refuseAJoinBehindACancellation() throws Exception {
        var answers = queued(() -> app.cancel(cara, carasBooking), () -> app.join(ana, pots));

        assertThat(answers.getFirst().status()).isEqualTo(200);
        assertThat(answers.getLast().status()).as(answers.getLast().body()).isEqualTo(409);
        assertThat(answers.getLast().type()).isEqualTo("seats-available");
        assertThat(seats()).isEqualTo("1 0 1 0");
    }

    @Test
    @DisplayName("RULE-07 a join just before a cancellation: the one who joined gets the seat")
    void should_promoteAJoinAheadOfACancellation() throws Exception {
        var answers = queued(() -> app.join(ana, pots), () -> app.cancel(cara, carasBooking));

        assertThat(answers.getFirst().status()).isEqualTo(201);
        assertThat(answers.getLast().status()).isEqualTo(200);
        assertThat(seats()).isEqualTo("2 0 2 0");
        assertThat(outbox.rowsTo("ana@example.com")).hasSize(1);
    }

    @Test
    @DisplayName("FR-44 two cancellations at once with two waiting: both are promoted, neither cancellation fails")
    void should_promoteBothWaiting() throws Exception {
        waiting(ana);
        waiting(ben);

        var answers = queued(() -> app.cancel(cara, carasBooking), () -> app.cancel(dan, dansBooking));

        assertThat(answers)
                .allSatisfy(
                        answer -> assertThat(answer.status()).as(answer.body()).isEqualTo(200));
        assertThat(seats()).isEqualTo("2 0 2 0");
        assertThat(outbox.rowsTo("ana@example.com")).hasSize(1);
        assertThat(outbox.rowsTo("ben@example.com")).hasSize(1);
    }

    @RepeatedTest(10)
    @DisplayName("NFR-04 capacity raised while somebody cancels and somebody joins: the queue takes the seats in turn")
    void should_keepTheQueueThroughARaiseACancellationAndAJoin() throws Exception {
        waiting(ana);
        waiting(ben);
        var eve = accounts.customer("eve@example.com", "Eve Park", true);

        var answers = LockWaits.together(List.<Supplier<BookingFixture.Answer>>of(
                () -> app.edit(mira, pots, "Pinch pots", "2027-01-16T10:00", 120, 3),
                () -> app.cancel(cara, carasBooking),
                () -> app.join(eve, pots)));

        assertThat(answers)
                .extracting(BookingFixture.Answer::status)
                .as(answers.toString())
                .containsExactly(200, 200, 201);
        // Dan, Ana and Ben hold the three seats; Eve is next, whatever the order.
        assertThat(seats()).isEqualTo("3 1 3 1");
        assertThat(app.state(eve, pots)
                        .json()
                        .get("waitlistEntry")
                        .get("position")
                        .asInt())
                .isEqualTo(1);
    }

    @Test
    @DisplayName("NFR-05 a double join: one entry, and the second answer names it")
    void should_joinOnce() throws Exception {
        var answers = queued(() -> app.join(ana, pots), () -> app.join(ana, pots));

        assertThat(answers.getFirst().status()).isEqualTo(201);
        assertThat(answers.getLast().status()).as(answers.getLast().body()).isEqualTo(409);
        assertThat(answers.getLast().type()).isEqualTo("already-waiting");
        // The index behind the rule answers already-waiting too, but cannot name the entry.
        assertThat(answers.getLast().json().path("existingId").asString())
                .isEqualTo(answers.getFirst().json().get("id").asString());
        assertThat(seats()).isEqualTo("2 1 2 1");
    }

    @Test
    @DisplayName("RULE-06 two joins at once get different positions, first come first")
    void should_numberJoiners() throws Exception {
        var answers = queued(() -> app.join(ana, pots), () -> app.join(ben, pots));

        assertThat(answers.getFirst().json().get("position").asInt()).isEqualTo(1);
        assertThat(answers.getLast().json().get("position").asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("FR-43 leaving just before a cancellation: the next one gets the seat")
    void should_passOverALeaver() throws Exception {
        var hers = waiting(ana);
        waiting(ben);

        var answers = queued(() -> app.leave(ana, hers), () -> app.cancel(cara, carasBooking));

        assertThat(answers.getFirst().status()).isEqualTo(200);
        assertThat(answers.getLast().status()).isEqualTo(200);
        assertThat(app.state(ben, pots).json().get("booking").isNull()).isFalse();
        assertThat(seats()).isEqualTo("2 0 2 0");
        assertThat(outbox.rowsTo("ana@example.com")).isEmpty();
    }

    @Test
    @DisplayName("FR-43 leaving just after the promotion: refused by the rule, which sees the entry promoted")
    void should_refuseALeaverAlreadyPromoted() throws Exception {
        var hers = waiting(ana);

        var answers = queued(() -> app.cancel(cara, carasBooking), () -> app.leave(ana, hers));

        assertThat(answers.getFirst().status()).isEqualTo(200);
        // Without the lock the row version stops it, with 412.
        assertThat(answers.getLast().status()).as(answers.getLast().body()).isEqualTo(422);
        assertThat(answers.getLast().type()).isEqualTo("entry-not-waiting");
        assertThat(seats()).isEqualTo("2 0 2 0");
    }
}
