package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** AC-26.10: the limit of NFR-12 on a customer's own waitlist joins, counted apart from bookings. */
@IntegrationTest
class WaitlistJoinLimitIT {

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
    private Instant start;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        start = clock.instant();
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
    }

    private UUID fullClass(String title) {
        return tx.execute(status -> classes.aClassWithBookings(mira, title, "2027-03-20T10:00", 1, 1));
    }

    private void at(Duration after) {
        clock.set(start.plus(after));
    }

    private String join(UUID customer, UUID classId) {
        var answer = app.join(customer, classId);
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json().get("id").asString();
    }

    private void joinAndLeave(UUID customer, UUID classId) {
        var entry = join(customer, classId);
        assertThat(app.leave(customer, entry).status()).isEqualTo(200);
    }

    private List<Long> stored() {
        return tx.execute(status -> jdbc.sql("""
                        select (select count(*) from waitlist_entries) as e, (select count(*) from bookings) as b,
                               (select count(*) from email_outbox) as m""")
                .query((row, index) -> List.of(row.getLong("e"), row.getLong("b"), row.getLong("m")))
                .single());
    }

    private void refused(BookingFixture.Answer answer, long retryAfter) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(429);
        assertThat(answer.type()).isEqualTo("rate-limited");
        assertThat(answer.retryAfter()).isEqualTo(String.valueOf(retryAfter));
        assertThat(answer.json().get("detail").asString())
                .isEqualTo("You’ve joined waitlists very often in a short time, so you’re not on this one. Try again"
                        + " later, or call (212) 555-0147.");
    }

    private String held(UUID customer) {
        return tx.execute(
                status -> jdbc.sql("select id::text from bookings where customer_id = :id and status = 'CONFIRMED'")
                        .param("id", customer)
                        .query(String.class)
                        .single());
    }

    @Test
    @DisplayName("AC-26.10 two customers cancelling and rejoining in turn are stopped at the 6th join")
    void should_stopTheLoop() {
        var pots = classes.scheduled(mira, "Pinch pots", "2027-03-20T10:00", 1);
        assertThat(app.book(ana, pots).status()).isEqualTo(201);
        join(ben, pots);
        var holder = ana;
        var other = ben;
        var joins = new java.util.HashMap<UUID, Integer>(Map.of(ana, 0, ben, 1));

        for (int round = 1; ; round++) {
            at(Duration.ofMinutes(round));
            // Every cancellation still promotes the one who waits.
            assertThat(app.cancel(holder, held(holder)).status()).isEqualTo(200);
            assertThat(held(other)).isNotBlank();
            if (joins.get(holder) == 5) {
                break;
            }
            join(holder, pots);
            joins.merge(holder, 1, Integer::sum);
            var next = holder;
            holder = other;
            other = next;
        }
        var before = stored();

        // The one stopped is whoever reached 5 first; their first join was at minute 0 (Ben) or 1 (Ana).
        var first = holder.equals(ben) ? Duration.ZERO : Duration.ofMinutes(1);
        var waited = Duration.between(start, clock.instant());
        refused(
                app.join(holder, pots),
                Duration.ofHours(24).plus(first).minus(waited).toSeconds());
        assertThat(stored()).isEqualTo(before);
    }

    @Test
    @DisplayName("AC-26.10 the 6th join of one class passes at exactly 24 hours after the first")
    void should_limitTheClass() {
        var glazing = fullClass("Glazing");
        for (int i = 0; i < 5; i++) {
            at(Duration.ofMinutes(i));
            joinAndLeave(ana, glazing);
        }
        at(Duration.ofHours(24).minusSeconds(1));
        refused(app.join(ana, glazing), 1);
        join(ben, glazing);
        at(Duration.ofHours(24));
        join(ana, glazing);
    }

    @Test
    @DisplayName("AC-26.10 the 21st join in 60 minutes is refused, passes at exactly 60, and leaving works")
    void should_limitTheHour() {
        var entries = new ArrayList<String>();
        for (int i = 0; i < 20; i++) {
            at(Duration.ofSeconds(i));
            entries.add(join(ana, fullClass("Class " + i)));
        }
        var next = fullClass("Raku");
        var before = stored();

        at(Duration.ofMinutes(60).minusSeconds(1));
        refused(app.join(ana, next), 1);
        assertThat(stored()).isEqualTo(before);
        assertThat(app.leave(ana, entries.getFirst()).status()).isEqualTo(200);
        // Joins have their own count: bookings are still open to her.
        assertThat(app.book(ana, classes.scheduled(mira, "Free", "2027-03-20T10:00", 6))
                        .status())
                .isEqualTo(201);
        at(Duration.ofMinutes(60));
        join(ana, next);
    }

    @Test
    @DisplayName("AC-26.10 entries made by staff and bookings don't count")
    void should_countOnlyOwnJoins() {
        var glazing = fullClass("Glazing");
        for (int i = 0; i < 4; i++) {
            joinAndLeave(ana, glazing);
        }
        tx.executeWithoutResult(status -> {
            for (int i = 0; i < 25; i++) {
                var id = classes.entry(i < 6 ? glazing : fullClass("Staff " + i), ana);
                jdbc.sql("""
                                update waitlist_entries set status = 'LEFT', ended_at = :now, joined_at = :now,
                                    source = 'STAFF' where id = :id""")
                        .param("now", java.sql.Timestamp.from(clock.instant()))
                        .param("id", id)
                        .update();
            }
            for (int i = 0; i < 20; i++) {
                classes.booking(classes.scheduled(mira, "Booked " + i, "2027-03-20T10:00", 6), ana);
            }
        });

        join(ana, glazing);
    }
}
