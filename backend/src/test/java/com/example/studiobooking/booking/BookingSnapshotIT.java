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
 * A customer's reads answer from one moment. The test holds the waitlist table, so a read gets the caller's bookings
 * and then waits for the entries; a promotion commits in between. Reading each statement as of its own moment, the
 * caller would be neither booked nor waiting.
 */
@IntegrationTest
class BookingSnapshotIT {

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
    private UUID ana;
    private UUID pots;
    private UUID carasBooking;
    private UUID anasEntry;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-10T12:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var cara = accounts.customer("cara@example.com", "Cara Li", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        carasBooking = tx.execute(status -> classes.booking(pots, cara));
        anasEntry = tx.execute(status -> classes.entry(pots, ana));
    }

    private BookingFixture.Answer readAcrossAPromotion(Supplier<BookingFixture.Answer> read) throws Exception {
        return new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("lock table waitlist_entries in access exclusive mode")
                                .update(),
                        List.of(read),
                        this::promoteAna)
                .getFirst();
    }

    private void promoteAna() {
        jdbc.sql("update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = booked_at where id = :id")
                .param("id", carasBooking)
                .update();
        jdbc.sql("update waitlist_entries set status = 'PROMOTED', ended_at = now() where id = :id")
                .param("id", anasEntry)
                .update();
        jdbc.sql("""
                        insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by,
                                              promoted_from_entry_id)
                        select :id, c.id, :customer, 'CONFIRMED', 'PROMOTION', now(), c.start_at, :entry
                        from classes c where c.id = :class""")
                .param("id", UUID.randomUUID())
                .param("customer", ana)
                .param("entry", anasEntry)
                .param("class", pots)
                .update();
    }

    @Test
    @DisplayName("FR-33 class state read across a promotion shows the place from before it, not nothing")
    void should_answerTheStateFromOneMoment() throws Exception {
        var answer = readAcrossAPromotion(() -> app.state(ana, pots));

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("booking").isNull()).isTrue();
        assertThat(answer.json().get("waitlistEntry").isNull())
                .as(answer.body())
                .isFalse();
        assertThat(app.state(ana, pots).json().get("booking").isNull()).isFalse();
    }

    @Test
    @DisplayName("FR-33 My bookings read across a promotion still lists the place")
    void should_answerMyBookingsFromOneMoment() throws Exception {
        var answer = readAcrossAPromotion(() -> app.items(ana, "scope=UPCOMING"));

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("content").size()).as(answer.body()).isEqualTo(1);
        assertThat(answer.json().get("content").get(0).get("kind").asString()).isEqualTo("WAITLIST_ENTRY");
    }
}
