package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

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
 * A class cancellation or capacity change against a command on the same class, in both forced orders: each waits for
 * the class lock and then judges the class as the other left it (ADR-001).
 */
@IntegrationTest
class ClassChangesConcurrencyIT {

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
    private UUID pots;
    private String carasSeat;

    @BeforeEach
    void aClassWithOneOfTwoSeatsTaken() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 2);
        carasSeat = app.book(cara, pots).json().get("id").asString();
    }

    private void fill() {
        app.book(ben, pots);
    }

    private List<BookingFixture.Answer> inOrder(
            Supplier<BookingFixture.Answer> first, Supplier<BookingFixture.Answer> second) throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(first, second));
    }

    @Test
    @DisplayName("FR-63 a booking first: the cancellation ends it too and tells its owner")
    void should_cancelTheBookingMadeJustBefore() throws Exception {
        var answers = inOrder(() -> app.book(ana, pots), () -> app.cancelClass(mira, pots));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 200);
        assertThat(answers.get(1).json().get("cancelledBookings").asInt()).isEqualTo(2);
        assertThat(held()).isZero();
        assertThat(mails("CLASS_CANCELLED")).isEqualTo(2);
    }

    @Test
    @DisplayName("FR-63 the cancellation first: the booking is refused")
    void should_refuseTheBookingBehind() throws Exception {
        var answers = inOrder(() -> app.cancelClass(mira, pots), () -> app.book(ana, pots));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 422);
        assertThat(answers.get(1).type()).isEqualTo("class-cancelled");
        assertThat(held()).isZero();
    }

    @Test
    @DisplayName("FR-63 a join first: the place is cancelled; the cancellation first: the join is refused")
    void should_keepNobodyWaitingOnACancelledClass() throws Exception {
        fill();
        var joinFirst = inOrder(() -> app.join(ana, pots), () -> app.cancelClass(mira, pots));

        assertThat(joinFirst).extracting(BookingFixture.Answer::status).containsExactly(201, 200);
        assertThat(joinFirst.get(1).json().get("cancelledWaitlistEntries").asInt())
                .isEqualTo(1);
        assertThat(waiting()).isZero();

        aClassWithOneOfTwoSeatsTaken();
        fill();
        var cancelFirst = inOrder(() -> app.cancelClass(mira, pots), () -> app.join(ana, pots));

        assertThat(cancelFirst).extracting(BookingFixture.Answer::status).containsExactly(200, 422);
        assertThat(waiting()).isZero();
    }

    @Test
    @DisplayName("FR-63 a customer cancelling behind the class cancellation gets one email, not two")
    void should_notCancelTwice() throws Exception {
        var answers = inOrder(() -> app.cancelClass(mira, pots), () -> app.cancel(cara, carasSeat));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 422);
        assertThat(answers.get(1).type()).isEqualTo("booking-not-confirmed");
        assertThat(mails("BOOKING_CANCELLED")).isZero();
        assertThat(mails("CLASS_CANCELLED")).isEqualTo(1);
    }

    @Test
    @DisplayName("FR-63 a promotion in progress is cancelled with the rest")
    void should_cancelTheSeatJustPromoted() throws Exception {
        fill();
        app.join(ana, pots);

        var answers = inOrder(() -> app.cancel(cara, carasSeat), () -> app.cancelClass(mira, pots));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 200);
        assertThat(answers.get(1).json().get("cancelledBookings").asInt()).isEqualTo(2);
        assertThat(answers.get(1).json().get("cancelledWaitlistEntries").asInt())
                .isZero();
        assertThat(held()).isZero();
        assertThat(mails("CLASS_CANCELLED")).isEqualTo(2);
    }

    @Test
    @DisplayName("FR-63 two cancellations of one class: one does it, one answers zero")
    void should_cancelOnce() throws Exception {
        var answers = inOrder(() -> app.cancelClass(mira, pots), () -> app.cancelClass(mira, pots));

        assertThat(answers)
                .extracting(answer -> answer.json().get("cancelledBookings").asInt())
                .containsExactly(1, 0);
        assertThat(mails("CLASS_CANCELLED")).isEqualTo(1);
    }

    @Test
    @DisplayName("FR-27 FR-62 lowering the capacity behind a booking is refused; before it, the booking is")
    void should_neverHoldMoreThanALoweredCapacity() throws Exception {
        var bookFirst = inOrder(() -> app.book(ana, pots), () -> app.resize(mira, pots, 1));

        assertThat(bookFirst).extracting(BookingFixture.Answer::status).containsExactly(201, 422);
        assertThat(bookFirst.get(1).type()).isEqualTo("capacity-below-booked");

        aClassWithOneOfTwoSeatsTaken();
        var lowerFirst = inOrder(() -> app.resize(mira, pots, 1), () -> app.book(ana, pots));

        assertThat(lowerFirst).extracting(BookingFixture.Answer::status).containsExactly(200, 409);
        assertThat(lowerFirst.get(1).type()).isEqualTo("class-full");
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("RULE-07 a booking that arrives while seats are added does not jump the queue")
    void should_giveTheNewSeatToTheQueue() throws Exception {
        fill();
        app.join(ana, pots);
        var dan = accounts.customer("dan@example.com", "Dan Weiss", true);

        var answers = inOrder(() -> app.resize(mira, pots, 3), () -> app.book(dan, pots));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 409);
        assertThat(waiting()).isZero();
        assertThat(mails("SEAT_PROMOTED")).isEqualTo(1);
        app.assertSeats(pots, 3);
    }

    private long held() {
        return count("bookings where status = 'CONFIRMED'");
    }

    private long waiting() {
        return count("waitlist_entries where status = 'WAITING'");
    }

    private long mails(String template) {
        return count("email_outbox where template = '" + template + "'");
    }

    private long count(String from) {
        return tx.execute(status ->
                jdbc.sql("select count(*) from " + from).query(Long.class).single());
    }
}
