package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.BiFunction;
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
 * NFR-12 under parallel requests: at 19 of 20, two requests for different classes hold different class locks, so only
 * the lock on the account row makes them count one after the other. No database constraint stands behind the limit.
 */
@IntegrationTest
class BookingLimitConcurrencyIT {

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
    private Instant start;

    @BeforeEach
    void setUp() {
        prepare();
    }

    private void prepare() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        start = clock.instant();
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
    }

    private UUID aClass(String title, int bookings) {
        return tx.execute(
                status -> classes.aClassWithBookings(mira, title, "2027-03-20T10:00", 1 + bookings, bookings));
    }

    private UUID fullClass(String title) {
        return tx.execute(status -> classes.aClassWithBookings(mira, title, "2027-03-20T10:00", 1, 1));
    }

    private void nineteen(BiFunction<UUID, UUID, BookingFixture.Answer> request, boolean full) {
        for (int i = 0; i < 19; i++) {
            var classId = full ? fullClass("Class " + i) : aClass("Class " + i, 0);
            assertThat(request.apply(ana, classId).status()).isEqualTo(201);
        }
    }

    private long ownRows(String table) {
        return tx.execute(status -> jdbc.sql("select count(*) from " + table + " where customer_id = :id")
                .param("id", ana)
                .query(Long.class)
                .single());
    }

    /**
     * Both queue for the account row. The first in the queue has read the later time and commits first, so the second
     * has to count a row that is later than its own "now".
     */
    private List<BookingFixture.Answer> queued(
            BiFunction<UUID, UUID, BookingFixture.Answer> request, UUID one, UUID two) throws Exception {
        List<Supplier<BookingFixture.Answer>> requests = List.of(
                () -> {
                    clock.set(start.plus(Duration.ofMinutes(2)));
                    return request.apply(ana, one);
                },
                () -> {
                    clock.set(start.plus(Duration.ofMinutes(1)));
                    return request.apply(ana, two);
                });
        return new LockWaits(jdbc, tx).behindRowOf("ana@example.com", requests);
    }

    @Test
    @DisplayName("AC-18.10 at 19, two bookings queued for the account: one is made, one refused")
    void should_letOneBookingPass() throws Exception {
        nineteen(app::book, false);

        var answers = queued(app::book, aClass("Glazing", 0), aClass("Raku", 0));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 429);
        // Until the oldest of the 20 leaves, counted from the second request's own, earlier time.
        assertThat(answers.getLast().retryAfter()).isEqualTo("3540");
        assertThat(ownRows("bookings")).isEqualTo(20);
    }

    @Test
    @DisplayName("AC-26.10 at 19, two joins queued for the account: one is made, one refused")
    void should_letOneJoinPass() throws Exception {
        nineteen(app::join, true);

        var answers = queued(app::join, fullClass("Glazing"), fullClass("Raku"));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(201, 429);
        assertThat(ownRows("waitlist_entries")).isEqualTo(20);
    }

    @RepeatedTest(10)
    @DisplayName("AC-18.10 at 19, two bookings sent at the same moment: never both")
    void should_neverPassBoth() throws Exception {
        prepare();
        nineteen(app::book, false);
        var glazing = aClass("Glazing", 0);
        var raku = aClass("Raku", 0);

        var answers = LockWaits.together(
                List.<Supplier<BookingFixture.Answer>>of(() -> app.book(ana, glazing), () -> app.book(ana, raku)));

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactlyInAnyOrder(201, 429);
        assertThat(ownRows("bookings")).isEqualTo(20);
    }
}
