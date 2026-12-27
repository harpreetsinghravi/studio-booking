package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** US-33 (FR-69, FR-70, RULE-12) and the past item of AC-20.2, on the whole application. */
@IntegrationTest
class AttendanceApiIT {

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
    private UUID wheel;
    private UUID anas;
    private UUID bens;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-12T19:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        wheel = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", 8);
        anas = tx.execute(status -> classes.booking(wheel, ana));
        bens = tx.execute(status -> classes.booking(wheel, ben));
    }

    private String markOnRoster(UUID bookingId) {
        for (var row : app.roster(mira, wheel).json().get("bookings")) {
            if (row.get("bookingId").asString().equals(bookingId.toString())) {
                return row.get("attendance").isNull()
                        ? null
                        : row.get("attendance").asString();
            }
        }
        throw new AssertionError("not on the roster");
    }

    private long marks() {
        return tx.execute(status -> jdbc.sql("select count(*) from attendance_marks")
                .query(Long.class)
                .single());
    }

    @Test
    @DisplayName("AC-33.1 AC-33.2 marks show on the roster, can be changed, and keep who first marked and who last")
    void should_markAndChange() {
        assertThat(app.mark(mira, anas, "ATTENDED").status()).isEqualTo(200);
        var first = app.mark(mira, bens, "NO_SHOW");
        assertThat(markOnRoster(anas)).isEqualTo("ATTENDED");
        assertThat(markOnRoster(bens)).isEqualTo("NO_SHOW");

        app.now("2027-01-13T10:00");
        var olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        var changed = app.mark(olu, bens, "ATTENDED");

        assertThat(changed.status()).as(changed.body()).isEqualTo(200);
        assertThat(changed.json().get("value").asString()).isEqualTo("ATTENDED");
        assertThat(changed.json().get("firstMarkedAt")).isEqualTo(first.json().get("firstMarkedAt"));
        assertThat(changed.json().get("updatedAt").asString()).isEqualTo("2027-01-13T15:00:00Z");
        assertThat(markOnRoster(bens)).isEqualTo("ATTENDED");
        var row = tx.execute(status -> jdbc.sql(
                        "select first_marked_by, created_by, updated_by from attendance_marks where booking_id = :id")
                .param("id", bens)
                .query()
                .singleRow());
        assertThat(row.get("first_marked_by")).isEqualTo(mira);
        assertThat(row.get("created_by")).isEqualTo(mira);
        assertThat(row.get("updated_by")).isEqualTo(olu);
        assertThat(marks()).isEqualTo(2);
    }

    @Test
    @DisplayName("FR-69 the same value again changes nothing, not even who last changed it")
    void should_changeNothingOnARepeat() {
        var first = app.mark(mira, anas, "ATTENDED");
        app.now("2027-01-13T10:00");
        var olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);

        var again = app.mark(olu, anas, "ATTENDED");

        assertThat(again.json()).isEqualTo(first.json());
    }

    @ParameterizedTest(name = "at {0} status {1}")
    @CsvSource({
        "2027-01-12T18:29:59, 422, attendance-window-not-open",
        "2027-01-12T18:30:00, 200,",
        "2027-01-12T18:30:01, 200,",
        "2027-01-19T18:29:59, 200,",
        "2027-01-19T18:30:00, 200,",
        "2027-01-19T18:30:01, 422, attendance-window-closed"
    })
    @DisplayName("AC-33.3 AC-33.4 AC-33.5 from the start to 7 days after, both ends included")
    void should_keepTheWindow(String at, int status, String type) {
        app.now(at);

        var answer = app.mark(mira, anas, "ATTENDED");

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(marks()).isEqualTo(status == 200 ? 1 : 0);
        assertThat(app.roster(mira, wheel)
                        .json()
                        .get("attendanceWindow")
                        .get("open")
                        .asBoolean())
                .isEqualTo(status == 200);
        if (type != null) {
            assertThat(answer.type()).isEqualTo(type);
        }
    }

    @Test
    @DisplayName("AC-33.3 AC-33.5 FR-70 the refusals say when marking is or was possible")
    void should_sayWhen() {
        app.now("2027-01-12T18:29");
        var early = app.mark(mira, anas, "ATTENDED").json();
        assertThat(early.get("detail").asString()).isEqualTo("You can mark attendance from 6:30 PM EST.");
        assertThat(early.get("markableFrom").asString()).isEqualTo("2027-01-12T23:30:00Z");

        app.now("2027-01-11T23:59");
        assertThat(app.mark(mira, anas, "ATTENDED").json().get("detail").asString())
                .isEqualTo("You can mark attendance from Tue 12 Jan 2027, 6:30 PM EST.");

        app.now("2027-01-20T09:00");
        var late = app.mark(mira, anas, "ATTENDED").json();
        assertThat(late.get("detail").asString())
                .isEqualTo("The 7-day window to change attendance ended on Tue 19 Jan 2027, 6:30 PM EST.");
        assertThat(late.get("markableUntil").asString()).isEqualTo("2027-01-19T23:30:00Z");
    }

    @ParameterizedTest(name = "at {0} status {1}")
    @CsvSource({"2027-03-16T18:29:59, 200", "2027-03-16T18:30:00, 200", "2027-03-16T18:30:01, 422"})
    @DisplayName("AC-33.8 the 7 days are calendar days across the change to summer time: an hour less than 7 x 24")
    void should_countCalendarDays(String at, int status) {
        app.now("2027-03-09T12:00");
        var spring = classes.scheduled(mira, "Spring class", "2027-03-09T18:30", 8);
        var booking = tx.execute(s -> classes.booking(spring, ana));
        app.now(at);

        var answer = app.mark(mira, booking, "ATTENDED");

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
    }

    @ParameterizedTest(name = "at {0} status {1}")
    @CsvSource({"2027-11-09T18:29:59, 200", "2027-11-09T18:30:00, 200", "2027-11-09T18:30:01, 422"})
    @DisplayName(
            "AC-33.8 the 7 days are calendar days across the change back from summer time: an hour more than 7 x 24")
    void should_countCalendarDaysInAutumn(String at, int status) {
        app.now("2027-11-02T12:00");
        var autumn = classes.scheduled(mira, "Autumn class", "2027-11-02T18:30", 8);
        var booking = tx.execute(s -> classes.booking(autumn, ana));
        app.now(at);

        var answer = app.mark(mira, booking, "ATTENDED");

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(marks()).isEqualTo(status == 200 ? 1 : 0);
    }

    @Test
    @DisplayName("AC-33.7 a started class with nobody booked has an empty roster and an open window")
    void should_openAnEmptyRoster() {
        var empty = classes.scheduled(mira, "Raku", "2027-01-12T18:00", 8);

        var roster = app.roster(mira, empty).json();

        assertThat(roster.get("bookings")).isEmpty();
        assertThat(roster.get("attendanceWindow").get("open").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("FR-69 only a Confirmed booking can be marked; an unknown one is 404; a bad value 400")
    void should_refuseOtherRequests() {
        tx.executeWithoutResult(
                status -> jdbc.sql("update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = booked_at"
                                + " where id = :id")
                        .param("id", anas)
                        .update());

        var cancelled = app.mark(mira, anas, "ATTENDED");

        assertThat(cancelled.status()).isEqualTo(422);
        assertThat(cancelled.type()).isEqualTo("booking-not-confirmed");
        assertThat(app.mark(mira, UUID.randomUUID(), "ATTENDED").status()).isEqualTo(404);
        assertThat(app.mark(mira, "pots", "ATTENDED").status()).isEqualTo(404);
        assertThat(app.mark(mira, bens, "LATE").status()).isEqualTo(400);
        assertThat(marks()).isZero();
    }

    @Test
    @DisplayName("AC-20.2 an attended class and a cancelled one are both past items, newest first, with their status")
    void should_showTheMarkInMyBookings() {
        app.now("2027-01-04T10:00");
        var cancelled = classes.scheduled(mira, "Glazing", "2027-01-14T10:00", 8);
        assertThat(app.book(ana, cancelled).status()).isEqualTo(201);
        var booking = app.state(ana, cancelled).json().get("booking").get("id").asString();
        assertThat(app.cancel(ana, booking).status()).isEqualTo(200);
        app.now("2027-01-15T10:00");
        assertThat(app.mark(mira, anas, "ATTENDED").status()).isEqualTo(200);

        var items = app.items(ana, "scope=PAST").json().get("content");

        assertThat(items).hasSize(2);
        var newest = items.get(0).get("booking");
        assertThat(newest.get("status").asString()).isEqualTo("CANCELLED_BY_CUSTOMER");
        assertThat(newest.get("attendance").isNull()).isTrue();
        var attended = items.get(1).get("booking");
        assertThat(attended.get("status").asString()).isEqualTo("CONFIRMED");
        assertThat(attended.get("attendance").asString()).isEqualTo("ATTENDED");
        assertThat(app.mine(ana, anas).json().get("attendance").asString()).isEqualTo("ATTENDED");
        assertThat(app.state(ana, wheel).json().get("booking").get("attendance").asString())
                .isEqualTo("ATTENDED");
        // Ben's is his own: nothing of Ana's mark reaches him.
        assertThat(app.mine(ben, bens).json().get("attendance").isNull()).isTrue();
    }

    @Test
    @DisplayName("K2 a booking row held for longer than the lock timeout answers 503 busy and stores nothing")
    void should_answerBusy() throws Exception {
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from bookings where id = :id for update")
                        .param("id", anas)
                        .query(UUID.class)
                        .single();
                held.countDown();
                try {
                    release.await(15, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();

            BookingFixture.Answer answer;
            try {
                answer = app.mark(mira, anas, "ATTENDED");
            } finally {
                release.countDown();
            }
            holder.get();

            assertThat(answer.status()).isEqualTo(503);
            assertThat(answer.type()).isEqualTo("busy");
            assertThat(answer.retryAfter()).isEqualTo("2");
        }
        assertThat(marks()).isZero();
    }

    @Test
    @DisplayName("a mark keeps its booking: the database refuses to delete the booking under it, and odd values")
    void should_holdTheConstraints() {
        app.mark(mira, anas, "ATTENDED");

        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () -> tx.executeWithoutResult(status -> jdbc.sql("delete from bookings where id = :id")
                                .param("id", anas)
                                .update()))
                .hasMessageContaining("fk_attendance_marks_booking_id");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> tx.executeWithoutResult(status ->
                        jdbc.sql("update attendance_marks set value = 'LATE'").update()))
                .hasMessageContaining("ck_attendance_marks_value");
    }
}
