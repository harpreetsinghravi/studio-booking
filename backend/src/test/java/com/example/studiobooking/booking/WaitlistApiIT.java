package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** US-26 to US-28 through the whole application on PostgreSQL. */
@IntegrationTest
class WaitlistApiIT {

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

    @Autowired
    EntityManagerFactory entityManagers;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID cara;
    private UUID dan;
    /** Saturday 16 January 2027, 10:00 in New York: cut-off 08:00, one seat, Cara's. */
    private UUID pots;

    /** Tuesday 12 January 2027, 18:30: cancel-by Monday 18:30, cut-off 16:30, one seat, Cara's. */
    private UUID wheel;

    private String carasWheel;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        dan = accounts.customer("dan@example.com", "Dan Weiss", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        wheel = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", 1);
        book(cara, pots);
        carasWheel = book(cara, wheel);
    }

    private String book(UUID customer, UUID classId) {
        var answer = app.book(customer, classId);
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json().get("id").asString();
    }

    private JsonNode join(UUID customer, UUID classId) {
        var answer = app.join(customer, classId);
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json();
    }

    private void assertRefused(BookingFixture.Answer answer, int status, String type, String detail) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.type()).isEqualTo(type);
        assertThat(answer.json().get("detail").asString()).isEqualTo(detail);
    }

    private int position(UUID customer, JsonNode entry) {
        return app.entry(customer, entry.get("id").asString())
                .json()
                .get("position")
                .asInt();
    }

    private String entryStatus(JsonNode entry) {
        return tx.execute(status -> jdbc.sql("select status from waitlist_entries where id = cast(:id as uuid)")
                .param("id", entry.get("id").asString())
                .query(String.class)
                .single());
    }

    private List<String> templatesTo(String email) {
        return outbox.rowsTo(email).stream()
                .map(mail -> (String) mail.get("template"))
                .toList();
    }

    /** Every class's counters agree with its rows. */
    private void assertCounters() {
        assertThat(tx.<Long>execute(status -> jdbc.sql("""
                        select count(*) from classes c
                        where confirmed_count <> (select count(*) from bookings b
                                                  where b.class_id = c.id and b.status = 'CONFIRMED')
                           or waiting_count <> (select count(*) from waitlist_entries w
                                                where w.class_id = c.id and w.status = 'WAITING')""").query(Long.class).single()))
                .isZero();
    }

    private JsonNode state(UUID customer, UUID classId) {
        return app.state(customer, classId).json();
    }

    @Test
    @DisplayName("AC-26.1 AC-26.2 AC-09.2 the schedule offers the waitlist of a full class; joiners get 1 and 2")
    void should_joinInOrder() {
        var shown = app.details(pots).json();
        assertThat(shown.get("availability").asString()).isEqualTo("FULL");
        assertThat(shown.get("waitlistOpen").asBoolean()).isTrue();

        var first = app.join(ana, pots);
        app.now("2027-01-04T09:05");
        var second = app.join(ben, pots);

        assertThat(first.status()).as(first.body()).isEqualTo(201);
        var id = first.json().get("id").asString();
        assertThat(first.location()).isEqualTo("http://localhost/api/v1/me/waitlist-entries/" + id);
        assertThat(first.json().get("status").asString()).isEqualTo("WAITING");
        assertThat(first.json().get("position").asInt()).isEqualTo(1);
        assertThat(first.json().get("joinedAt").asString()).isEqualTo("2027-01-04T14:00:00Z");
        assertThat(first.json().get("endedAt").isNull()).isTrue();
        assertThat(first.json().get("promotedBookingId").isNull()).isTrue();
        assertThat(first.json().get("classInfo").get("title").asString()).isEqualTo("Pinch pots");
        assertThat(second.json().get("position").asInt()).isEqualTo(2);
        assertThat(state(ben, pots).get("waitlistEntry").get("position").asInt())
                .isEqualTo(2);
        assertThat(state(ben, pots).get("booking").isNull()).isTrue();
        assertThat(templatesTo("ana@example.com")).isEmpty();
        assertCounters();
    }

    @Test
    @DisplayName("RULE-17 joining is no activity of the account; a promotion is")
    void should_countOnlyThePromotionAsActivity() {
        join(ana, wheel);
        Supplier<String> lastBooking = () -> tx.execute(
                status -> jdbc.sql("""
                        select case when last_booking_at is null then 'none'
                                    when last_booking_at = timestamptz '2027-01-10T17:00:00Z' then 'promotion'
                                    else 'other' end
                        from accounts where id = :id""").param("id", ana).query(String.class).single());
        assertThat(lastBooking.get()).isEqualTo("none");

        app.now("2027-01-10T12:00");
        app.cancel(cara, carasWheel);

        assertThat(lastBooking.get()).isEqualTo("promotion");
    }

    @Test
    @DisplayName("AC-26.3 AC-26.6 AC-29 a free seat, a second join and a booked class are refused")
    void should_refuseAJoin() {
        var free = classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 2);
        assertRefused(app.join(ana, free), 409, "seats-available", "A seat is free now. Book it instead.");

        var entry = join(ana, pots);
        var again = app.join(ana, pots);
        assertRefused(again, 409, "already-waiting", "You’re already on the waitlist for this class.");
        assertThat(again.json().get("existingId").asString())
                .isEqualTo(entry.get("id").asString());

        var booked = app.join(cara, pots);
        assertRefused(booked, 409, "already-booked", "You’re already booked for this class.");
        assertThat(booked.json().get("existingId").asString()).isNotBlank();

        var booking = app.book(ana, pots);
        assertRefused(booking, 409, "already-waiting", "You’re already on the waitlist for this class.");
        assertThat(booking.json().get("existingId").asString())
                .isEqualTo(entry.get("id").asString());
        assertCounters();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-16T07:59:59, 201", "2027-01-16T08:00:00, 422", "2027-01-16T08:00:01, 422"})
    @DisplayName("AC-26.4 AC-26.5 the waitlist takes a join at 07:59:59 and none from 08:00:00")
    void should_closeAtTheCutoff(String now, int status) {
        app.now(now);

        var answer = app.join(ben, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        if (status == 422) {
            assertThat(answer.type()).isEqualTo("waitlist-closed");
            assertThat(answer.json().get("detail").asString()).isEqualTo("The waitlist for this class has closed.");
        }
    }

    @Test
    @DisplayName("AC-26.9 across the spring change the cut-off is 2 elapsed hours before: 1:00:00 AM EST")
    void should_countElapsedHours() {
        var early = classes.scheduled(mira, "Dawn raku", "2027-03-14T04:00", 1);
        app.now("2027-03-13T12:00");
        book(cara, early);
        clock.set(java.time.Instant.parse("2027-03-14T05:59:59Z"));
        join(ana, early);
        clock.set(java.time.Instant.parse("2027-03-14T06:00:00Z"));

        assertRefused(app.join(ben, early), 422, "waitlist-closed", "The waitlist for this class has closed.");
    }

    @Test
    @DisplayName("FR-31 a started, cancelled or unknown class takes nobody; a recorded closing does not either")
    void should_refuseAClosedClass() {
        var recorded = classes.scheduled(mira, "Slab work", "2027-01-20T10:00", 1);
        book(cara, recorded);
        tx.executeWithoutResult(status -> classes.closeWaitlist(recorded));
        var cancelled = classes.scheduled(mira, "Tiles", "2027-01-21T10:00", 1);
        tx.executeWithoutResult(status -> classes.cancel(cancelled));

        assertThat(app.join(ana, recorded).type()).isEqualTo("waitlist-closed");
        assertThat(app.join(ana, cancelled).type()).isEqualTo("class-cancelled");
        assertThat(app.join(ana, UUID.randomUUID()).status()).isEqualTo(404);
        app.now("2027-01-16T10:00:00");
        assertThat(app.join(ana, pots).type()).isEqualTo("class-started");
    }

    @Test
    @DisplayName("AC-26.7 AC-26.8 a visitor, or a join naming somebody else, makes no entry")
    void should_joinOnlyForTheSignedIn() {
        var visitor = app.send(post("/api/v1/me/waitlist-entries")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"classId\":\"" + pots + "\"}"));
        var naming = app.joinWith(ana, "{\"classId\":\"" + pots + "\",\"customerId\":\"" + ben + "\"}");

        assertThat(visitor.status()).isEqualTo(401);
        assertThat(naming.status()).isEqualTo(400);
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from waitlist_entries")
                        .query(Long.class)
                        .single()))
                .isZero();
    }

    @Test
    @DisplayName("AC-27.1 AC-27.2 leaving moves the others up; joining again goes to the back; leaving twice is 200")
    void should_leaveAndRejoin() {
        var hers = join(ana, pots);
        var his = join(ben, pots);
        app.now("2027-01-05T09:00");

        var left = app.leave(ana, hers.get("id").asString());

        assertThat(left.status()).as(left.body()).isEqualTo(200);
        assertThat(left.json().get("status").asString()).isEqualTo("LEFT");
        assertThat(left.json().get("position").isNull()).isTrue();
        assertThat(left.json().get("endedAt").asString()).isEqualTo("2027-01-05T14:00:00Z");
        assertThat(position(ben, his)).isEqualTo(1);
        app.now("2027-01-05T10:00");
        assertThat(app.leave(ana, hers.get("id").asString()).json()).isEqualTo(left.json());

        var again = join(ana, pots);

        assertThat(again.get("id")).isNotEqualTo(hers.get("id"));
        assertThat(again.get("position").asInt()).isEqualTo(2);
        assertThat(position(ben, his)).isEqualTo(1);
        assertCounters();
    }

    @Test
    @DisplayName("AC-27.3 FR-35 another customer's entry is not found, to read and to leave; so is an odd id")
    void should_hideOthersEntries() {
        var his = join(ben, pots).get("id").asString();
        // 36 characters that UUID.fromString would take for some id.
        var odd = "0192f0a0a-000-7000-8000-00000000000a";

        for (var id : new String[] {his, UUID.randomUUID().toString(), "pots", "1-1-1-1-1", odd}) {
            var asked = app.entry(ana, id);
            var left = app.leave(ana, id);
            assertThat(asked.status()).isEqualTo(404);
            assertThat(left.status()).isEqualTo(404);
            assertThat(asked.json().get("detail").asString()).isEqualTo("This waitlist entry doesn’t exist.");
            assertThat(left.json().get("detail").asString()).isEqualTo("This waitlist entry doesn’t exist.");
        }
        assertThat(app.entry(ben, his).json().get("status").asString()).isEqualTo("WAITING");
    }

    @Test
    @DisplayName("AC-28.1 a cancellation gives the seat to the first: one email to her, the next moves up, still full")
    void should_promoteTheFirst() {
        var hers = join(ana, wheel);
        var his = join(ben, wheel);
        app.now("2027-01-10T12:00");

        var cancelled = app.cancel(cara, carasWheel);

        assertThat(cancelled.status()).as(cancelled.body()).isEqualTo(200);
        var booking = state(ana, wheel).get("booking");
        assertThat(booking.get("status").asString()).isEqualTo("CONFIRMED");
        assertThat(booking.get("source").asString()).isEqualTo("PROMOTION");
        assertThat(booking.get("cancelBy").asString()).isEqualTo("2027-01-11T23:30:00Z");
        var entry = app.entry(ana, hers.get("id").asString()).json();
        assertThat(entry.get("status").asString()).isEqualTo("PROMOTED");
        assertThat(entry.get("position").isNull()).isTrue();
        assertThat(entry.get("promotedBookingId").asString())
                .isEqualTo(booking.get("id").asString());
        assertThat(position(ben, his)).isEqualTo(1);
        assertThat(app.details(wheel).json().get("availability").asString()).isEqualTo("FULL");
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("ben@example.com")).isEmpty();
        assertThat(templatesTo("mira@example.com")).isEmpty();
        var mail = outbox.rowsTo("ana@example.com").getFirst();
        assertThat(mail.get("payload").toString()).contains("2027-01-11T23:30:00Z", "Wheel throwing basics");
        assertThat(mail.get("status")).isEqualTo("PENDING");
        assertCounters();
    }

    @Test
    @DisplayName("ADR-001 with three waiting one cancellation promotes exactly one, by staff as by the customer")
    void should_promoteExactlyOne() {
        join(ana, wheel);
        var second = join(ben, wheel);
        var third = join(dan, wheel);

        var answer = app.cancelFor(mira, carasWheel);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(state(ana, wheel).get("booking").isNull()).isFalse();
        assertThat(position(ben, second)).isEqualTo(1);
        assertThat(position(dan, third)).isEqualTo(2);
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("cara@example.com"))
                .contains("BOOKING_CANCELLED")
                .doesNotContain("SEAT_PROMOTED");
        app.cancelFor(mira, carasWheel);
        assertThat(position(ben, second)).isEqualTo(1);
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertCounters();
    }

    @ParameterizedTest
    @CsvSource({
        // At the 24-hour mark the usual rule holds; a second later the cut-off is the cancel-by time (RULE-09).
        "2027-01-11T18:29:59, 2027-01-11T23:30:00Z",
        "2027-01-11T18:30:00, 2027-01-11T23:30:00Z",
        "2027-01-11T18:30:01, 2027-01-12T21:30:00Z",
        "2027-01-11T20:00:00, 2027-01-12T21:30:00Z",
        "2027-01-12T16:29:59, 2027-01-12T21:30:00Z"
    })
    @DisplayName("AC-28.3 AC-28.8 the cancel-by time of a promotion, around the 24-hour mark and up to the cut-off")
    void should_setTheCancelByOfAPromotion(String now, String cancelBy) {
        var hers = join(ana, wheel);
        app.now(now);

        var cancelled = app.cancelFor(mira, carasWheel);

        assertThat(cancelled.status()).as(cancelled.body()).isEqualTo(200);
        assertThat(entryStatus(hers)).isEqualTo("PROMOTED");
        assertThat(state(ana, wheel).get("booking").get("cancelBy").asString()).isEqualTo(cancelBy);
        assertCounters();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-12T16:30:00, 200", "2027-01-12T16:30:01, 422"})
    @DisplayName("AC-28.4 AC-28.5 somebody promoted late cancels until the cut-off, to the second")
    void should_cancelAPromotionUpToTheCutoff(String now, int status) {
        join(ana, wheel);
        app.now("2027-01-11T20:00");
        app.cancelFor(mira, carasWheel);
        var booking = state(ana, wheel).get("booking").get("id").asString();
        app.now(now);

        var answer = app.cancel(ana, booking);

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        if (status == 422) {
            assertThat(answer.json().get("detail").asString())
                    .isEqualTo("Too late to cancel online. Please contact the studio.");
        }
    }

    @ParameterizedTest
    @CsvSource({"2027-01-12T16:30:00", "2027-01-12T16:31:00"})
    @DisplayName("AC-28.6 from the cut-off nobody is promoted: the seat is open to anyone, the waiting one included")
    void should_notPromoteAfterTheCutoff(String now) {
        var hers = join(ana, wheel);
        var his = join(ben, wheel);
        app.now(now);

        app.cancelFor(mira, carasWheel);

        assertThat(app.details(wheel).json().get("seatsLeft").asInt()).isEqualTo(1);
        assertThat(entryStatus(hers)).isEqualTo("WAITING");
        assertThat(templatesTo("ana@example.com")).isEmpty();
        // Her own entry, which the closing run has not reached yet, does not stand in her way (FR-26).
        var booked = app.book(ana, wheel);
        assertThat(booked.status()).as(booked.body()).isEqualTo(201);
        assertThat(booked.json().get("source").asString()).isEqualTo("SELF");
        assertThat(entryStatus(hers)).isEqualTo("NOT_PROMOTED");
        assertThat(entryStatus(his)).isEqualTo("WAITING");
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED");
        assertCounters();
    }

    @Test
    @DisplayName("AC-19.2 AC-19.3 just filled up: the waitlist is offered before the cut-off and not after it")
    void should_offerTheWaitlist() {
        var before = app.book(ben, pots);
        assertThat(before.type()).isEqualTo("class-full");
        assertThat(before.json().get("waitlistOpen").asBoolean()).isTrue();
        assertThat(app.join(ben, pots).status()).isEqualTo(201);

        app.now("2027-01-16T08:30");
        var after = app.book(dan, pots);

        assertThat(after.type()).isEqualTo("class-full");
        assertThat(after.json().get("waitlistOpen").asBoolean()).isFalse();
        assertThat(app.details(pots).json().get("waitlistOpen").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("FR-61 new seats go to the longest waiting first; the rest keep their order")
    void should_fillNewSeats() {
        join(ana, pots);
        join(ben, pots);
        var third = join(dan, pots);

        var edited = app.send(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/staff/classes/" + pots)
                .with(com.example.studiobooking.support.TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant()))
                .with(csrf())
                .header("If-Match", "\"0\"")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title":"Pinch pots","description":"A fixture class for tests.",
                         "startLocal":"2027-01-16T10:00","durationMinutes":120,"teacherId":"%s","capacity":3}""".formatted(mira)));

        assertThat(edited.status()).as(edited.body()).isEqualTo(200);
        assertThat(edited.json().get("confirmedCount").asInt()).isEqualTo(3);
        assertThat(edited.json().get("waitingCount").asInt()).isEqualTo(1);
        assertThat(state(ana, pots).get("booking").isNull()).isFalse();
        assertThat(state(ben, pots).get("booking").isNull()).isFalse();
        assertThat(position(dan, third)).isEqualTo(1);
        assertCounters();
    }

    @Test
    @DisplayName("an entry whose account is no longer Active is ended and the next one gets the seat")
    void should_passOverAClosedAccount() {
        var hers = join(ana, wheel);
        join(ben, wheel);
        // What no command does yet: account closure (4a) ends the entries itself.
        tx.executeWithoutResult(status -> jdbc.sql("""
                        update accounts set status = 'UNCONFIRMED', password_hash = null, email_confirmed_at = null
                        where id = :id""").param("id", ana).update());

        var cancelled = app.cancel(cara, carasWheel);

        assertThat(cancelled.status()).as(cancelled.body()).isEqualTo(200);
        assertThat(entryStatus(hers)).isEqualTo("LEFT");
        assertThat(state(ben, wheel).get("booking").isNull()).isFalse();
        assertCounters();
    }

    @Test
    @DisplayName("AC-20.1 FR-34 My bookings lists bookings and places by class start, ended ones under past")
    void should_listPlaces() {
        var later = classes.scheduled(mira, "Raku", "2027-01-23T10:00", 1);
        book(cara, later);
        book(ana, classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 2));
        join(dan, later);
        var second = join(ana, later);
        var promoted = join(ana, wheel);
        app.now("2027-01-10T12:00");
        app.cancel(cara, carasWheel);

        var upcoming = app.items(ana, "scope=UPCOMING").json();
        var past = app.items(ana, "scope=PAST").json();

        assertThat(upcoming.get("content").valueStream())
                .extracting(item -> item.get("classInfo").get("title").asString() + " "
                        + item.get("kind").asString())
                .containsExactly("Wheel throwing basics BOOKING", "Glazing BOOKING", "Raku WAITLIST_ENTRY");
        var waiting = upcoming.get("content").get(2);
        assertThat(waiting.get("id")).isEqualTo(second.get("id"));
        assertThat(waiting.get("booking").isNull()).isTrue();
        assertThat(waiting.get("waitlistEntry").get("position").asInt()).isEqualTo(2);
        assertThat(past.get("content").valueStream())
                .extracting(item -> item.get("waitlistEntry").get("status").asString())
                .containsExactly("PROMOTED");
        assertThat(past.get("content").get(0).get("id")).isEqualTo(promoted.get("id"));
        assertThat(past.get("content").get(0).get("waitlistEntry").get("promotedBookingId"))
                .isEqualTo(upcoming.get("content").get(0).get("id"));
    }

    @Test
    @DisplayName("NFR-01 My bookings costs the same statements for one place as for four")
    void should_listWithoutPerRowStatements() {
        join(ana, pots);
        var one = statements(() -> app.items(ana, "scope=UPCOMING"));
        for (int day = 20; day < 23; day++) {
            var full = classes.scheduled(mira, "Class " + day, "2027-01-" + day + "T10:00", 1);
            book(cara, full);
            join(ana, full);
        }

        var four = statements(() -> app.items(ana, "scope=UPCOMING"));

        assertThat(four).isEqualTo(one);
    }

    private long statements(Supplier<BookingFixture.Answer> request) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        var answer = request.get();
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return statistics.getPrepareStatementCount();
    }

    @Test
    @DisplayName("FR-43 an entry that ended otherwise can't be left")
    void should_refuseToLeaveAnEndedEntry() {
        var hers = join(ana, wheel);
        app.cancel(cara, carasWheel);

        assertRefused(
                app.leave(ana, hers.get("id").asString()),
                422,
                "entry-not-waiting",
                "You’re no longer on this waitlist.");
    }
}
