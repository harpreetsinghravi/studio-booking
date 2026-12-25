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
 * The customer and a teacher cancel the same booking at once: one terminal status, one email, one freed seat. The
 * loser is refused by the rule, which read the booking under the class lock ({@code booking-not-confirmed}). Without
 * that lock it is stopped only by the row version or the database's guard, which answer otherwise.
 */
@IntegrationTest
class CustomerVsStaffCancelConcurrencyIT {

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
    private UUID pots;
    private UUID booking;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
        booking = tx.execute(status -> classes.booking(pots, ana));
    }

    @Test
    @DisplayName("NFR-04 the customer first in the queue: Cancelled by customer, staff are told it already was")
    void should_keepTheCustomers() throws Exception {
        var answers = queued(() -> app.cancel(ana, booking), () -> app.cancelFor(mira, booking));

        oneWon(answers.getFirst(), answers.getLast(), "CANCELLED_BY_CUSTOMER");
    }

    @Test
    @DisplayName("NFR-04 the teacher first in the queue: Cancelled by staff, the customer is told it already was")
    void should_keepTheStaffs() throws Exception {
        var answers = queued(() -> app.cancelFor(mira, booking), () -> app.cancel(ana, booking));

        oneWon(answers.getFirst(), answers.getLast(), "CANCELLED_BY_STAFF");
    }

    @RepeatedTest(20)
    @DisplayName("NFR-04 both at the same moment: one of them wins and the other is refused by the rule")
    void should_cancelOnce() throws Exception {
        List<Supplier<BookingFixture.Answer>> both =
                List.of(() -> app.cancel(ana, booking), () -> app.cancelFor(mira, booking));

        var answers = LockWaits.together(both);

        var customerWon = answers.getFirst().status() == 200;
        oneWon(
                answers.get(customerWon ? 0 : 1),
                answers.get(customerWon ? 1 : 0),
                customerWon ? "CANCELLED_BY_CUSTOMER" : "CANCELLED_BY_STAFF");
    }

    /** The two requests wait for the class in this order. */
    private List<BookingFixture.Answer> queued(
            Supplier<BookingFixture.Answer> first, Supplier<BookingFixture.Answer> second) throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(first, second));
    }

    private void oneWon(BookingFixture.Answer winner, BookingFixture.Answer loser, String status) {
        assertThat(winner.status()).as(winner.body()).isEqualTo(200);
        assertThat(winner.json().get("status").asString()).isEqualTo(status);
        assertThat(loser.status()).as(loser.body()).isEqualTo(422);
        assertThat(loser.type()).isEqualTo("booking-not-confirmed");
        String stored = tx.execute(
                s -> jdbc.sql("select status from bookings").query(String.class).single());
        assertThat(stored).isEqualTo(status);
        app.assertSeats(pots, 0);
        assertThat(outbox.count()).isOne();
    }
}
