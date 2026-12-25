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
 * AC-28.2: Cara cancels while Dan books; Ana, who is waiting, gets the seat. Dan's refusal is the rule's, which says
 * the waitlist is open: the database's check behind it answers without that.
 */
@IntegrationTest
class PromotionVsBookingConcurrencyIT {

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
    private UUID cara;
    private UUID dan;
    private UUID pots;
    private UUID carasBooking;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-10T12:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        dan = accounts.customer("dan@example.com", "Dan Weiss", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        carasBooking = tx.execute(status -> classes.booking(pots, cara));
        tx.executeWithoutResult(status -> classes.entry(pots, ana));
    }

    private Supplier<BookingFixture.Answer> caraCancels() {
        return () -> app.cancel(cara, carasBooking);
    }

    private Supplier<BookingFixture.Answer> danBooks() {
        return () -> app.book(dan, pots);
    }

    private void anaHasTheSeat(BookingFixture.Answer cancellation, BookingFixture.Answer booking) {
        assertThat(cancellation.status()).as(cancellation.body()).isEqualTo(200);
        assertThat(booking.status()).as(booking.body()).isEqualTo(409);
        assertThat(booking.type()).isEqualTo("class-full");
        assertThat(booking.json().path("waitlistOpen").asBoolean())
                .as("waitlistOpen in %s", booking.json())
                .isTrue();
        assertThat(app.state(ana, pots).json().get("booking").get("source").asString())
                .isEqualTo("PROMOTION");
        app.assertSeats(pots, 1);
        assertThat(app.bookingsOf(dan)).isZero();
        assertThat(outbox.rowsTo("ana@example.com")).hasSize(1);
        assertThat(outbox.rowsTo("dan@example.com")).isEmpty();
    }

    @Test
    @DisplayName("AC-28.2 the cancellation first in the queue for the class")
    void should_keepTheSeatFromALaterBooking() throws Exception {
        var answers = new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(caraCancels(), danBooks()));

        anaHasTheSeat(answers.getFirst(), answers.getLast());
    }

    @Test
    @DisplayName("AC-28.2 the booking first in the queue for the class")
    void should_keepTheSeatFromAnEarlierBooking() throws Exception {
        var answers = new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(danBooks(), caraCancels()));

        anaHasTheSeat(answers.getLast(), answers.getFirst());
    }

    @RepeatedTest(20)
    @DisplayName("AC-28.2 NFR-04 both at the same moment")
    void should_promoteWhateverTheOrder() throws Exception {
        var answers = LockWaits.together(List.of(caraCancels(), danBooks()));

        anaHasTheSeat(answers.getFirst(), answers.getLast());
    }
}
