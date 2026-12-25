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
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A new start or length racing a booking (FR-59, ADR-001). The order in which they take the class lock is forced, both
 * ways: the booking stands and the edit is refused, or the edit stands and the booking belongs to the new time.
 */
@IntegrationTest
class ClassEditVsBookingConcurrencyIT {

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

    @ParameterizedTest
    @CsvSource({"2027-01-16T11:00, 120", "2027-01-16T10:00, 180"})
    @DisplayName("AC-12.3 a booking that gets the class first stands, and the time edit is refused")
    void should_refuseTheEditAfterABooking(String startLocal, int duration) throws Exception {
        var answers = inOrder(() -> app.book(ana, pots), () -> app.edit(mira, pots, startLocal, duration));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(201);
        assertThat(answers.get(1).status()).as(answers.get(1).body()).isEqualTo(422);
        assertThat(answers.get(1).type()).isEqualTo("time-locked");
        app.assertSeats(pots, 1);
        var shown = app.details(pots).json();
        assertThat(shown.get("startLocal").asString()).isEqualTo("2027-01-16T10:00");
        assertThat(shown.get("durationMinutes").asInt()).isEqualTo(120);
    }

    @ParameterizedTest
    @CsvSource({
        "2027-01-16T11:00, 120, 2027-01-15T16:00:00Z, 2027-01-16T18:00:00Z",
        "2027-01-16T10:00, 180, 2027-01-15T15:00:00Z, 2027-01-16T18:00:00Z"
    })
    @DisplayName("AC-12.2 FR-36 an edit that gets the class first stands, and the booking follows the new time")
    void should_bookTheNewTimeAfterAnEdit(String startLocal, int duration, String cancelBy, String endAt)
            throws Exception {
        var answers = inOrder(() -> app.edit(mira, pots, startLocal, duration), () -> app.book(ana, pots));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertThat(answers.get(1).status()).as(answers.get(1).body()).isEqualTo(201);
        assertThat(answers.get(1).json().get("cancelBy").asString()).isEqualTo(cancelBy);
        assertThat(answers.get(1).json().get("classInfo").get("endAt").asString())
                .isEqualTo(endAt);
        app.assertSeats(pots, 1);
    }
}
