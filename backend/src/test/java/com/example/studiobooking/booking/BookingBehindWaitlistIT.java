package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * RULE-07 against a direct booking when a free seat stands beside people waiting, which no command leaves behind: it
 * takes a release without promotion, then a return to this one. The rows are written directly.
 */
@IntegrationTest
class BookingBehindWaitlistIT {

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
    private UUID mira;
    private UUID ana;
    private UUID dan;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        dan = accounts.customer("dan@example.com", "Dan Weiss", true);
    }

    /** Ana waits, and nobody holds any of these seats. */
    private UUID anaWaitingBesideFreeSeats(int capacity) {
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", capacity);
        tx.executeWithoutResult(status -> classes.entry(pots, ana));
        return pots;
    }

    @Test
    @DisplayName("FR-28 the last free seat goes to the one waiting, and the booking is told the class is full")
    void should_seatTheWaitingFirst() {
        var pots = anaWaitingBesideFreeSeats(1);

        var answer = app.book(dan, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(409);
        assertThat(answer.type()).isEqualTo("class-full");
        assertThat(answer.json().path("waitlistOpen").asBoolean()).isTrue();
        // The refusal does not undo the promotion.
        assertThat(app.state(ana, pots).json().get("booking").get("source").asString())
                .isEqualTo("PROMOTION");
        assertThat(outbox.rowsTo("ana@example.com")).hasSize(1);
        assertThat(app.bookingsOf(dan)).isZero();
        app.assertSeats(pots, 1);
        assertThat(app.join(dan, pots).status()).isEqualTo(201);
    }

    @Test
    @DisplayName("RULE-07 a seat left once the queue is served is booked")
    void should_bookWhatTheQueueLeaves() {
        var pots = anaWaitingBesideFreeSeats(2);

        var answer = app.book(dan, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        assertThat(outbox.rowsTo("ana@example.com")).hasSize(1);
        app.assertSeats(pots, 2);
    }

    @Test
    @DisplayName("RULE-07 the one waiting who books gets the seat by promotion and is told they hold it")
    void should_promoteTheWaitingCaller() {
        var pots = anaWaitingBesideFreeSeats(1);

        var answer = app.book(ana, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(409);
        assertThat(answer.type()).isEqualTo("already-booked");
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("FR-46 from the cut-off the free seat is anybody's")
    void should_bookFreelyAfterTheCutoff() {
        var pots = anaWaitingBesideFreeSeats(1);
        app.now("2027-01-16T08:00");

        var answer = app.book(dan, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        assertThat(app.bookingsOf(ana)).isZero();
    }
}
