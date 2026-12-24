package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** US-18 and US-19 through the whole application on PostgreSQL. */
@IntegrationTest
class BookingApiIT {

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
    private UUID pots;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        // Saturday 16 January 2027, 10:00 in New York: cancel-by Friday 10:00, cut-off Saturday 08:00.
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
    }

    private <T> T query(String sql, Class<T> type, Object... params) {
        return tx.execute(status -> {
            var spec = jdbc.sql(sql);
            for (var param : params) {
                spec = spec.param(param);
            }
            return spec.query(type).optional().orElse(null);
        });
    }

    private UUID fullClass() {
        return tx.execute(status -> classes.aClassWithBookings(mira, "Glazing", "2027-01-16T10:00", 2, 2));
    }

    @Test
    @DisplayName("AC-18.1 a booking is Confirmed, takes a seat and queues the confirmation")
    void should_book() {
        tx.executeWithoutResult(status -> classes.book(pots, 0));
        assertThat(app.details(pots).json().get("seatsLeft").asInt()).isEqualTo(6);

        var answer = app.book(ana, pots);

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        var booking = answer.json();
        assertThat(answer.location())
                .endsWith("/api/v1/me/bookings/" + booking.get("id").asString());
        assertThat(booking.propertyNames())
                .containsExactlyInAnyOrder(
                        "id",
                        "classInfo",
                        "status",
                        "source",
                        "bookedAt",
                        "cancelBy",
                        "cancellableOnline",
                        "cancelledAt",
                        "attendance");
        assertThat(booking.get("status").asString()).isEqualTo("CONFIRMED");
        assertThat(booking.get("source").asString()).isEqualTo("SELF");
        assertThat(booking.get("bookedAt").asString()).isEqualTo("2027-01-04T15:00:00Z");
        assertThat(booking.get("cancelBy").asString()).isEqualTo("2027-01-15T15:00:00Z");
        assertThat(booking.get("cancellableOnline").asBoolean()).isTrue();
        assertThat(booking.get("cancelledAt").isNull()).isTrue();
        var info = booking.get("classInfo");
        assertThat(info.get("title").asString()).isEqualTo("Pinch pots");
        assertThat(info.get("teacherName").asString()).isEqualTo("Mira Chen");
        assertThat(info.get("startAt").asString()).isEqualTo("2027-01-16T15:00:00Z");
        assertThat(info.get("endAt").asString()).isEqualTo("2027-01-16T17:00:00Z");
        app.assertSeats(pots, 1);
        assertThat(app.details(pots).json().get("seatsLeft").asInt()).isEqualTo(5);

        var mails = outbox.rowsTo("ana@example.com");
        assertThat(mails).singleElement().satisfies(mail -> {
            assertThat(mail).containsEntry("template", "BOOKING_CONFIRMED").containsEntry("status", "PENDING");
            assertThat(mail.get("payload").toString()).contains("Pinch pots", "Mira Chen", "2027-01-15T15:00:00Z");
        });
        assertThat(query("select created_by from bookings", UUID.class)).isEqualTo(ana);
    }

    @Test
    @DisplayName("FR-96 RULE-17 a booking is activity: a warned account is Active again; a refusal is not")
    void should_recordActivity() {
        tx.executeWithoutResult(status -> jdbc.sql("""
                        update accounts set inactivity_warned_at = now(), deletion_due_at = now() + interval '30 days'
                        where id = :id""").param("id", ana).update());
        var full = fullClass();

        assertThat(app.book(ana, full).status()).isEqualTo(409);
        assertThat(query(
                        "select count(*) from accounts where deletion_due_at is not null and last_booking_at is null",
                        Long.class))
                .isOne();

        assertThat(app.book(ana, pots).status()).isEqualTo(201);

        var account = tx.execute(status -> jdbc.sql("""
                        select last_booking_at = :now as booked, inactivity_warned_at, deletion_due_at, version
                        from accounts where id = :id""")
                .param("now", OffsetDateTime.ofInstant(clock.instant(), java.time.ZoneOffset.UTC))
                .param("id", ana)
                .query()
                .singleRow());
        assertThat(account)
                .containsEntry("booked", true)
                .containsEntry("inactivity_warned_at", null)
                .containsEntry("deletion_due_at", null)
                .containsEntry("version", 0L);
    }

    @Test
    @DisplayName("AC-18.2 a second booking is refused with the first one's id, and no seat or email is added")
    void should_refuseASecondBooking() {
        var first = app.book(ana, pots).json().get("id").asString();

        var answer = app.book(ana, pots);

        assertThat(answer.status()).isEqualTo(409);
        assertThat(answer.type()).isEqualTo("already-booked");
        assertThat(answer.json().get("detail").asString()).isEqualTo("You’re already booked for this class.");
        assertThat(answer.json().get("existingId").asString()).isEqualTo(first);
        app.assertSeats(pots, 1);
        assertThat(outbox.count()).isOne();
    }

    @Test
    @DisplayName("AC-18.3 an unfinished sign-up can't sign in and a visitor can't book: no booking row")
    void should_wantASignIn() throws Exception {
        var eve = accounts.customer("eve@example.com", "Eve Novak", false);

        var login = app.send(post("/api/v1/auth/login")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"eve@example.com\",\"password\":\"" + TestAccounts.PASSWORD + "\"}"));
        var anonymous = app.send(post("/api/v1/me/bookings")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"classId\":\"" + pots + "\"}"));

        assertThat(login.status()).isEqualTo(401);
        assertThat(anonymous.status()).isEqualTo(401);
        // Even a session that should not exist books nothing.
        assertThat(app.book(eve, pots).status()).isEqualTo(401);
        assertThat(app.bookingsOf(eve)).isZero();
        app.assertSeats(pots, 0);
    }

    @Test
    @DisplayName("AC-18.4 the class says online cancelling ends at the cancel-by time, to the second")
    void should_flipAtTheCancelByTime() {
        app.now("2027-01-15T10:00:00");
        assertThat(app.details(pots).json().get("cancellableOnlineIfBookedNow").asBoolean())
                .isTrue();
        var atTheLine = app.book(ana, pots).json();
        app.now("2027-01-15T10:00:01");
        assertThat(app.details(pots).json().get("cancellableOnlineIfBookedNow").asBoolean())
                .isFalse();
        var ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        var late = app.book(ben, pots);

        assertThat(atTheLine.get("cancellableOnline").asBoolean()).isTrue();
        assertThat(late.status()).isEqualTo(201);
        assertThat(late.json().get("cancellableOnline").asBoolean()).isFalse();
        assertThat(late.json().get("cancelBy").asString()).isEqualTo("2027-01-15T15:00:00Z");
        app.now("2027-01-15T11:00:00");
        assertThat(app.state(ana, pots)
                        .json()
                        .get("booking")
                        .get("cancellableOnline")
                        .asBoolean())
                .isFalse();
    }

    @Test
    @DisplayName("AC-18.5 booking is open 1 s before the start and refused at the start")
    void should_stopAtTheStart() {
        var ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        app.now("2027-01-16T09:59:59");
        assertThat(app.book(ana, pots).status()).isEqualTo(201);

        app.now("2027-01-16T10:00:00");
        var answer = app.book(ben, pots);

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.type()).isEqualTo("class-started");
        assertThat(answer.json().get("detail").asString()).isEqualTo("This class has already started.");
        assertThat(app.bookingsOf(ben)).isZero();
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("AC-18.6 a cancelled class is refused and says so")
    void should_refuseACancelledClass() {
        tx.executeWithoutResult(status -> classes.cancel(pots));

        var answer = app.book(ana, pots);

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.type()).isEqualTo("class-cancelled");
        assertThat(answer.json().get("detail").asString()).isEqualTo("This class has been cancelled.");
        assertThat(app.bookingsOf(ana)).isZero();
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-18.7 NFR-05 two presses at once make one booking; the other answer names it")
    void should_bookOnceOnADoubleSubmit() throws Exception {
        List<Supplier<BookingFixture.Answer>> presses = List.of(() -> app.book(ana, pots), () -> app.book(ana, pots));

        var answers = LockWaits.together(presses);

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactlyInAnyOrder(201, 409);
        var created =
                answers.stream().filter(a -> a.status() == 201).findFirst().orElseThrow();
        var refused =
                answers.stream().filter(a -> a.status() == 409).findFirst().orElseThrow();
        assertThat(refused.type()).isEqualTo("already-booked");
        assertThat(refused.json().get("existingId").asString())
                .isEqualTo(created.json().get("id").asString());
        app.assertSeats(pots, 1);
        assertThat(outbox.count()).isOne();
    }

    @Test
    @DisplayName("AC-18.8 a booking can't name another customer")
    void should_bookOnlyForTheCaller() {
        var ben = accounts.customer("ben@example.com", "Ben Okafor", true);

        var answer = app.book(ana, "{\"classId\":\"%s\",\"customerId\":\"%s\"}".formatted(pots, ben));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(app.bookingsOf(ben)).isZero();
        assertThat(app.bookingsOf(ana)).isZero();
    }

    @Test
    @DisplayName("AC-19.2 AC-19.3 a full class answers 409 and offers the waitlist until 2 h before the start")
    void should_saySoWhenFull() {
        var full = fullClass();

        app.now("2027-01-16T07:59:59");
        var open = app.book(ana, full);
        app.now("2027-01-16T08:00:00");
        var closed = app.book(ana, full);

        assertThat(open.status()).isEqualTo(409);
        assertThat(open.type()).isEqualTo("class-full");
        assertThat(open.json().get("detail").asString()).isEqualTo("This class has just filled up.");
        assertThat(open.json().get("waitlistOpen").asBoolean()).isTrue();
        assertThat(closed.type()).isEqualTo("class-full");
        assertThat(closed.json().get("waitlistOpen").asBoolean()).isFalse();
        app.assertSeats(full, 2);
        assertThat(app.bookingsOf(ana)).isZero();
    }

    @Test
    @DisplayName("FR-33 the class state shows the caller's own Confirmed booking and nobody else's")
    void should_showOwnStateOnly() {
        var ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        var booked = app.book(ana, pots).json();

        var mine = app.state(ana, pots).json();
        var theirs = app.state(ben, pots);

        assertThat(mine.get("classId").asString()).isEqualTo(pots.toString());
        assertThat(mine.get("booking").get("id").asString())
                .isEqualTo(booked.get("id").asString());
        assertThat(mine.get("waitlistEntry").isNull()).isTrue();
        assertThat(theirs.status()).isEqualTo(200);
        assertThat(theirs.json().get("booking").isNull()).isTrue();
        assertThat(theirs.body()).doesNotContain(booked.get("id").asString());

        tx.executeWithoutResult(
                status -> jdbc.sql("update bookings set status = 'CANCELLED_BY_STAFF', cancelled_at = now()")
                        .update());
        assertThat(app.state(ana, pots).json().get("booking").isNull()).isTrue();
    }

    @Test
    @DisplayName("FR-33 NFR-01 a class that does not exist is 404; the state costs a fixed number of statements")
    void should_readTheStateCheaply() {
        assertThat(app.state(ana, UUID.randomUUID()).status()).isEqualTo(404);
        assertThat(app.book(ana, UUID.randomUUID()).type()).isEqualTo("not-found");
        tx.executeWithoutResult(status -> classes.book(pots, 4));
        app.book(ana, pots);
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();

        assertThat(app.state(ana, pots).status()).isEqualTo(200);

        // The signed-in account, the class, its teacher's name and the caller's booking.
        assertThat(statistics.getPrepareStatementCount()).isLessThanOrEqualTo(4);
    }

    @Test
    @DisplayName("FR-30 an account removed while the booking waits for it books nothing: 401, never a 500")
    void should_refuseWhenTheAccountGoesMeanwhile() throws Exception {
        List<Supplier<BookingFixture.Answer>> request = List.of(() -> app.book(ana, pots));

        var answers = new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("delete from accounts where id = :id")
                                .param("id", ana)
                                .update(),
                        request);

        assertThat(answers.getFirst().status()).as(answers.getFirst().body()).isEqualTo(401);
        assertThat(answers.getFirst().type()).isEqualTo("session-ended");
        app.assertSeats(pots, 0);
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("ADR-001 a class held for longer than three attempts is 503 busy, and nothing is saved")
    void should_answerBusy() throws Exception {
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                app.lockClass(pots);
                held.countDown();
                try {
                    release.await(40, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();

            var answer = app.book(ana, pots);
            release.countDown();
            holder.get(10, TimeUnit.SECONDS);

            assertThat(answer.status()).isEqualTo(503);
            assertThat(answer.type()).isEqualTo("busy");
            assertThat(answer.retryAfter()).isEqualTo("2");
        } finally {
            release.countDown();
        }
        app.assertSeats(pots, 0);
        assertThat(outbox.count()).isZero();
    }
}
