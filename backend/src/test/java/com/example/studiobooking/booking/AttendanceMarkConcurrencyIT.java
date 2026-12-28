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
 * Two members of staff marking one booking: one row, and the one served later stands (FR-69). The booking row lock
 * makes the second wait and then see the first one's mark. Without it the second insert hits
 * uq_attendance_marks_booking_id (409) and the second change its stale version (412), so both must be 200 here.
 */
@IntegrationTest
class AttendanceMarkConcurrencyIT {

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
    private UUID booking;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-12T19:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        var ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var wheel = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", 8);
        booking = tx.execute(status -> classes.booking(wheel, ana));
    }

    /** Both queue for the booking row, Mira first. */
    private List<BookingFixture.Answer> both(String miras, String olus) throws Exception {
        List<Supplier<BookingFixture.Answer>> requests =
                List.of(() -> app.mark(mira, booking, miras), () -> app.mark(olu, booking, olus));
        return new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("select id from bookings where id = :id for update")
                                .param("id", booking)
                                .query(UUID.class)
                                .single(),
                        requests);
    }

    private String stored() {
        return tx.execute(status -> jdbc.sql(
                        "select concat_ws(' ', count(*), min(value), min(updated_by::text)) from attendance_marks")
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("two first marks at once: both saved, one row, the later one stands")
    void should_keepOneRow() throws Exception {
        var answers = both("ATTENDED", "NO_SHOW");

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 200);
        assertThat(stored()).isEqualTo("1 NO_SHOW " + olu);
    }

    @Test
    @DisplayName("two changes at once: both saved, the later one stands")
    void should_letTheLaterChangeStand() throws Exception {
        assertThat(app.mark(mira, booking, "NO_SHOW").status()).isEqualTo(200);

        var answers = both("ATTENDED", "NO_SHOW");

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 200);
        assertThat(stored()).isEqualTo("1 NO_SHOW " + olu);
    }
}
