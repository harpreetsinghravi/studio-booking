package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** AC-18.10: the limit of NFR-12 on a customer's own bookings, through the whole application. */
@IntegrationTest
class OwnRequestLimitIT {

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
        pots = aClass("Pinch pots", 6);
    }

    private UUID aClass(String title, int capacity) {
        return classes.scheduled(mira, title, "2027-03-20T10:00", capacity);
    }

    private void at(Duration after) {
        clock.set(start.plus(after));
    }

    private String book(UUID customer, UUID classId) {
        var answer = app.book(customer, classId);
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json().get("id").asString();
    }

    /** Twenty classes booked, one a second from the start. */
    private List<String> twenty() {
        var booked = new ArrayList<String>();
        for (int i = 0; i < 20; i++) {
            at(Duration.ofSeconds(i));
            booked.add(book(ana, aClass("Class " + i, 6)));
        }
        return booked;
    }

    /** Booked and cancelled again, so that the class is free for the next try. */
    private void bookAndCancel(UUID classId) {
        var id = book(ana, classId);
        assertThat(app.cancel(ana, id).status()).isEqualTo(200);
    }

    private String stored() {
        return tx.execute(status -> jdbc.sql("""
                        select concat_ws(' ', (select count(*) from bookings), (select count(*) from waitlist_entries),
                          (select count(*) from email_outbox),
                          (select string_agg(coalesce(last_booking_at::text, '-'), ',' order by id) from accounts))""").query(String.class).single());
    }

    private void refused(BookingFixture.Answer answer, long retryAfter) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(429);
        assertThat(answer.type()).isEqualTo("rate-limited");
        assertThat(answer.retryAfter()).isEqualTo(String.valueOf(retryAfter));
        assertThat(answer.json().get("detail").asString())
                .isEqualTo("You’ve booked very often in a short time, so your seat wasn’t booked. Try again later, or"
                        + " call (212) 555-0147.");
    }

    @Test
    @DisplayName("AC-18.10 the 21st booking in 60 minutes is refused, stores nothing, and passes at exactly 60 minutes")
    void should_limitTheHour() {
        var booked = twenty();
        // Cancelled ones count, and cancelling at the limit works.
        assertThat(app.cancel(ana, booked.get(7)).status()).isEqualTo(200);
        var before = stored();

        at(Duration.ofMinutes(30));
        refused(app.book(ana, pots), 1800);
        at(Duration.ofMinutes(60).minusSeconds(1));
        refused(app.book(ana, pots), 1);
        assertThat(stored()).isEqualTo(before);
        assertThat(app.book(accounts.customer("ben@example.com", "Ben Okafor", true), pots)
                        .status())
                .isEqualTo(201);

        // Refused tries don't count, so the wait never grows.
        at(Duration.ofMinutes(60));
        book(ana, aClass("Glazing", 6));
    }

    @Test
    @DisplayName("AC-18.10 the 6th booking of one class in 24 hours is refused until exactly 24 hours, clocks changing")
    void should_limitTheClass() {
        // Saturday 13 March 2027 at noon EST; New York's clocks move forward the next night.
        start = studioTime("2027-03-13T12:00").toInstant();
        for (int i = 0; i < 5; i++) {
            at(Duration.ofMinutes(i));
            bookAndCancel(pots);
        }
        var before = stored();

        at(Duration.ofMinutes(10));
        refused(app.book(ana, pots), 86_400 - 600);
        at(Duration.ofHours(24).minusSeconds(1));
        refused(app.book(ana, pots), 1);
        assertThat(stored()).isEqualTo(before);

        at(Duration.ofHours(24));
        assertThat(clock.instant()).isEqualTo(studioTime("2027-03-14T13:00").toInstant());
        book(ana, pots);
    }

    @Test
    @DisplayName("AC-18.10 when both limits apply, the later moment is the answer")
    void should_answerTheLaterMoment() {
        for (int i = 0; i < 5; i++) {
            at(Duration.ofSeconds(i));
            bookAndCancel(pots);
        }
        for (int i = 5; i < 20; i++) {
            at(Duration.ofSeconds(i));
            book(ana, aClass("Class " + i, 6));
        }

        at(Duration.ofMinutes(30));
        refused(app.book(ana, pots), 86_400 - 1800);
        refused(app.book(ana, aClass("Raku", 6)), 1800);
    }

    @Test
    @DisplayName("AC-18.10 bookings by staff and promotions don't count")
    void should_countOnlyOwnBookings() {
        for (int i = 0; i < 4; i++) {
            bookAndCancel(pots);
        }
        tx.executeWithoutResult(status -> {
            for (var source : new String[] {"STAFF", "PROMOTION"}) {
                for (int i = 0; i < 20; i++) {
                    var classId = i < 6 ? pots : aClass(source + i, 6);
                    var entry = source.equals("PROMOTION") ? endedEntry(classId) : null;
                    var id = classes.booking(classId, ana);
                    jdbc.sql("""
                                    update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = :now,
                                        booked_at = :now, source = :source,
                                        promoted_from_entry_id = cast(:entry as uuid)
                                    where id = :id""")
                            .param("now", java.sql.Timestamp.from(clock.instant()))
                            .param("source", source)
                            .param("entry", entry == null ? null : entry.toString())
                            .param("id", id)
                            .update();
                }
            }
        });

        book(ana, pots);
    }

    /** The waitlist entry a promoted booking came from. */
    private UUID endedEntry(UUID classId) {
        var id = classes.entry(classId, ana);
        jdbc.sql("update waitlist_entries set status = 'PROMOTED', ended_at = now() where id = :id")
                .param("id", id)
                .update();
        return id;
    }

    @Test
    @DisplayName("AC-18.10 already booked, full, started and cancelled come before the limit")
    void should_refuseForTheClassFirst() {
        var booked = twenty();
        var full = tx.execute(status -> classes.aClassWithBookings(mira, "Full", "2027-03-20T10:00", 2, 2));
        var cancelled = aClass("Off", 6);
        classes.cancel(cancelled);
        var past = classes.scheduled(mira, "Past", "2027-01-01T10:00", 6);
        var first = UUID.fromString(app.mine(ana, booked.getFirst())
                .json()
                .get("classInfo")
                .get("id")
                .asString());

        assertThat(app.book(ana, first).type()).isEqualTo("already-booked");
        assertThat(app.book(ana, full).type()).isEqualTo("class-full");
        assertThat(app.book(ana, cancelled).type()).isEqualTo("class-cancelled");
        assertThat(app.book(ana, past).type()).isEqualTo("class-started");
        assertThat(app.book(ana, pots).type()).isEqualTo("rate-limited");
    }
}
