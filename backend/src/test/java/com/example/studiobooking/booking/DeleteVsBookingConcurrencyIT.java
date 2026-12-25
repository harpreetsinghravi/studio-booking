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
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** A deletion racing the first booking (FR-65, FR-66): one of the two, never both, never a 500. */
@IntegrationTest
class DeleteVsBookingConcurrencyIT {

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

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
    }

    private List<BookingFixture.Answer> inOrder(
            Supplier<BookingFixture.Answer> first, Supplier<BookingFixture.Answer> second) throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), List.of(first, second));
    }

    @Test
    @DisplayName("AC-14.1 a deletion that gets the class first removes it, and the booking is 404")
    void should_notBookADeletedClass() throws Exception {
        var answers = inOrder(() -> app.remove(mira, pots), () -> app.book(ana, pots));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(204);
        assertThat(answers.get(1).status()).as(answers.get(1).body()).isEqualTo(404);
        assertThat(app.bookingsOf(ana)).isZero();
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-14.3 a booking that gets the class first stands, and the deletion is refused")
    void should_keepABookedClass() throws Exception {
        var answers = inOrder(() -> app.book(ana, pots), () -> app.remove(mira, pots));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(201);
        assertThat(answers.get(1).status()).as(answers.get(1).body()).isEqualTo(422);
        assertThat(answers.get(1).type()).isEqualTo("class-has-history");
        app.assertSeats(pots, 1);
    }
}
