package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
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

/**
 * AC-24.4, ADR-001: staff's bookings take the class lock, so of two for one seat the second is judged on what the
 * first left. The database's own checks stand behind the seat count and the one-seat rule and answer 409 too, but
 * without {@code waitlistOpen} and {@code existingId}: only the rule's answer has them.
 */
@IntegrationTest
class StaffBookingConcurrencyIT {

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
    private UUID olu;
    private UUID ana;
    private UUID ben;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
    }

    private UUID aClass(int capacity) {
        return classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", capacity);
    }

    private List<BookingFixture.Answer> behindTheClass(UUID classId, List<Supplier<BookingFixture.Answer>> requests)
            throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(classId), requests);
    }

    @Test
    @DisplayName("staff and a customer for the last seat: one gets it, the other hears that the class is full")
    void should_giveTheLastSeatOnce() throws Exception {
        var pots = aClass(1);

        var answers = behindTheClass(pots, List.of(() -> app.bookFor(mira, pots, ana), () -> app.book(ben, pots)));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 409);
        assertThat(answers.getLast().type()).isEqualTo("class-full");
        assertThat(answers.getLast().json().get("waitlistOpen").asBoolean()).isTrue();
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("the customer first in the queue: staff are told by the rules that the class is full")
    void should_tellStaffTheClassIsFull() throws Exception {
        var pots = aClass(1);

        var answers = behindTheClass(pots, List.of(() -> app.book(ben, pots), () -> app.bookFor(mira, pots, ana)));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 409);
        assertThat(answers.getLast().type()).isEqualTo("class-full");
        assertThat(answers.getLast().json().get("waitlistOpen").asBoolean()).isTrue();
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("two members of staff booking the same customer: one booking, the second is told of it")
    void should_bookACustomerOnce() throws Exception {
        var pots = aClass(4);

        var answers =
                behindTheClass(pots, List.of(() -> app.bookFor(mira, pots, ana), () -> app.bookFor(olu, pots, ana)));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 409);
        assertThat(answers.getLast().type()).isEqualTo("already-booked");
        assertThat(answers.getLast().json().get("existingId").asString())
                .isEqualTo(answers.getFirst().json().get("id").asString());
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("staff deactivated while their booking, waitlist join and mark wait: 403 each, nothing stored")
    void should_refuseStaffDeactivatedMidRequest() throws Exception {
        var pots = aClass(4);
        var full = aClass(1);
        var started = classes.scheduled(mira, "Raku", "2027-01-03T10:00", 4);
        var bens = tx.execute(status -> {
            classes.book(full, 1);
            return classes.booking(started, ben);
        });

        var answers = new LockWaits(jdbc, tx)
                .behind(
                        () -> accounts.setStatus(mira, AccountStatus.DEACTIVATED),
                        List.<Supplier<BookingFixture.Answer>>of(
                                () -> app.bookFor(mira, pots, ana),
                                () -> app.waitlistFor(mira, full, ana),
                                () -> app.mark(mira, bens, "ATTENDED")));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(403, 403, 403);
        app.assertSeats(pots, 0);
        assertThat(app.bookingsOf(ana)).isZero();
        assertThat(count("waitlist_entries")).isZero();
        assertThat(count("attendance_marks")).isZero();
        assertThat(count("email_outbox")).isZero();
    }

    private long count(String table) {
        return tx.execute(status ->
                jdbc.sql("select count(*) from " + table).query(Long.class).single());
    }

    @Test
    @DisplayName("staff adding to the waitlist while the only seat is being freed: told the seat is free, nobody stuck")
    void should_notLeaveSomebodyWaitingBesideAFreeSeat() throws Exception {
        var pots = aClass(1);
        var bens = app.bookFor(mira, pots, ben).json().get("id").asString();

        var answers =
                behindTheClass(pots, List.of(() -> app.cancelFor(olu, bens), () -> app.waitlistFor(mira, pots, ana)));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 409);
        assertThat(answers.getLast().type()).isEqualTo("seats-available");
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from waitlist_entries")
                        .query(Long.class)
                        .single()))
                .isZero();
    }
}
