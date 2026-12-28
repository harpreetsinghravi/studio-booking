package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.close;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static com.example.studiobooking.privacy.PrivacyWorld.type;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class AccountClosureIT {

    @Autowired
    RestTestClient client;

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

    private PrivacyWorld world;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
    }

    @Test
    @DisplayName("AC-37.1 closing inside 24 hours cancels the seat, promotes Ben, sends one account email and no"
            + " cancellation email, and signs Ana out everywhere")
    void should_closeAndPromote() {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 1);
        var ana = world.signIn(world.anaEmail);
        var secondDevice = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        var booking = book(ana, pots);
        join(ben, pots);
        clock.set(TestClasses.studioTime("2027-01-15T18:00").toInstant());
        ana = world.signIn(world.anaEmail);
        secondDevice = world.signIn(world.anaEmail);

        var answer = close(ana);

        assertThat(answer.status()).as(answer.body()).isEqualTo(204);
        assertThat(world.one(
                        "select status || ' ' || (customer_id is null) || ' ' || (cancelled_by is null)"
                                + " from bookings where id = ?::uuid",
                        booking))
                .isEqualTo("CANCELLED_BY_CUSTOMER true true");
        assertThat(world.strings(
                        "select source from bookings where customer_id = ? and status = 'CONFIRMED'", world.ben))
                .containsExactly("PROMOTION");
        assertThat(world.outbox())
                .containsExactlyInAnyOrder(
                        "BOOKING_CONFIRMED SKIPPED", "SEAT_PROMOTED PENDING", "ACCOUNT_CLOSED PENDING");
        assertThat(world.one("select recipient_email from email_outbox where template = 'ACCOUNT_CLOSED'"))
                .isEqualTo(world.anaEmail);
        assertThat(world.strings(
                        "select reason || ' ' || (exported_at is not null) from account_closures"
                                + " where account_id = ?",
                        world.ana))
                .containsExactly("CUSTOMER true");
        // This browser: the cookies are gone. The other one: its session ends at its next request.
        assertThat(ana.cookie("SESSION")).isNull();
        assertThat(ana.cookie("XSRF-TOKEN")).isNull();
        var elsewhere = secondDevice.get("/api/v1/me/profile");
        assertThat(elsewhere.status()).isEqualTo(401);
        assertThat(type(elsewhere)).isEqualTo("session-ended");
        assertThat(new ApiSession(client)
                        .login(world.anaEmail, TestAccounts.PASSWORD)
                        .status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("FR-83 waiting places end as Left without promoting the leaver; past and cancelled records stay as"
            + " they were, without her; her pending booking email is skipped and a true one is still sent")
    void should_endPlacesAndKeepHistory() {
        var full = world.aClass("Glazing", "2027-01-20T10:00", 1);
        var past = world.aClass("Raku", "2027-01-02T10:00", 4);
        var dropped = world.aClass("Throwing", "2027-01-21T10:00", 4);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        book(ben, full);
        var entry = join(ana, full);
        var attended = tx.execute(status -> classes.booking(past, world.ana));
        var mira = world.signIn(world.miraEmail);
        assertThat(mira.exchange(
                                "PUT",
                                "/api/v1/staff/bookings/" + attended + "/attendance",
                                Map.of("value", "ATTENDED"))
                        .status())
                .isEqualTo(200);
        var cancelled = book(ana, dropped);
        assertThat(ana.post("/api/v1/me/bookings/" + cancelled + "/cancel", null)
                        .status())
                .isEqualTo(200);

        assertThat(close(ana).status()).isEqualTo(204);

        assertThat(world.one(
                        "select status || ' ' || (customer_id is null) || ' ' || (ended_by is null)"
                                + " from waitlist_entries where id = ?::uuid",
                        entry))
                .isEqualTo("LEFT true true");
        assertThat(world.one("select status || ' ' || (customer_id is null) from bookings where id = ?", attended))
                .isEqualTo("CONFIRMED true");
        assertThat(world.outbox())
                .contains("BOOKING_CANCELLED PENDING", "BOOKING_CONFIRMED SKIPPED", "ACCOUNT_CLOSED PENDING");
        // AC-37.2: the roster of the past class still counts her mark, and names nobody.
        var roster = mira.get("/api/v1/staff/classes/" + past + "/roster");
        assertThat(roster.status()).isEqualTo(200);
        var row = roster.json().get("bookings").get(0);
        assertThat(row.get("attendance").asString()).isEqualTo("ATTENDED");
        assertThat(row.get("customer").isNull()).isTrue();
        assertThat(roster.body()).doesNotContain("Ana", world.anaEmail, world.ana.toString());
    }

    @Test
    @DisplayName("AC-37.1 at the closing instant a class that starts then keeps its booking; one a second later is"
            + " cancelled")
    void should_judgeAheadAtTheClosingInstant() {
        var starting = world.aClass("Raku", "2027-01-04T10:05:00", 4);
        var next = world.aClass("Glazing", "2027-01-04T10:05:01", 4);
        var onStart = tx.execute(status -> classes.booking(starting, world.ana));
        var ahead = tx.execute(status -> classes.booking(next, world.ana));
        var ana = world.signIn(world.anaEmail);
        clock.set(TestClasses.studioTime("2027-01-04T10:05:00").toInstant());

        assertThat(close(ana).status()).isEqualTo(204);

        assertThat(world.one("select status from bookings where id = ?", onStart))
                .isEqualTo("CONFIRMED");
        assertThat(world.one("select status from bookings where id = ?", ahead)).isEqualTo("CANCELLED_BY_CUSTOMER");
    }

    @Test
    @DisplayName("AC-37.3 the same address can sign up again, and the new account is empty")
    void should_allowSigningUpAgain() {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 4);
        var ana = world.signIn(world.anaEmail);
        book(ana, pots);
        assertThat(close(ana).status()).isEqualTo(204);

        var again = new ApiSession(client)
                .fetchCsrf()
                .post(
                        "/api/v1/auth/sign-up",
                        Map.of("name", "Ana Ruiz", "email", world.anaEmail, "adultConfirmed", true));

        assertThat(again.status()).as(again.body()).isEqualTo(201);
        var id = world.one("select id::text from accounts where email = ?", world.anaEmail);
        assertThat(id).isNotEqualTo(world.ana.toString());
        assertThat(world.one("select count(*) from bookings where customer_id = ?::uuid", id))
                .isEqualTo("0");
    }

    @Test
    @DisplayName("AC-37.4 a wrong password changes nothing; the fifth locks, here and at sign-in alike (NFR-12)")
    void should_refuseAWrongPassword() {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 4);
        var ana = world.signIn(world.anaEmail);
        book(ana, pots);
        var wrong = Map.of("password", "not her password at all");

        for (int attempt = 1; attempt <= 5; attempt++) {
            var answer = ana.post("/api/v1/me/closure", wrong);
            assertThat(answer.status()).as(answer.body()).isEqualTo(422);
            assertThat(type(answer)).isEqualTo("wrong-password");
            assertThat(answer.json().get("detail").asString())
                    .isEqualTo("Your password is incorrect. Your account is still open.");
        }
        var locked = close(ana);

        assertThat(locked.status()).isEqualTo(422);
        assertThat(type(locked)).isEqualTo("sign-in-locked");
        assertThat(locked.json().get("retryAt").asString()).isNotBlank();
        assertThat(locked.headers().getFirst("Retry-After")).isEqualTo("900");
        assertThat(new ApiSession(client)
                        .login(world.anaEmail, TestAccounts.PASSWORD)
                        .status())
                .isEqualTo(423);
        assertThat(world.one("select count(*) from accounts where id = ?", world.ana))
                .isEqualTo("1");
        assertThat(world.one("select status from bookings where customer_id = ?", world.ana))
                .isEqualTo("CONFIRMED");
        clock.advance(Duration.ofMinutes(15));
        assertThat(close(ana).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-37.5 naming another account is 409 and closes neither; staff are refused; input is checked")
    void should_onlyEverCloseTheSessionsAccount() {
        var ben = world.signIn(world.benEmail);
        var mira = world.signIn(world.miraEmail);
        var body = Map.of("password", TestAccounts.PASSWORD);

        var another = ben.namingAccount(world.ana).post("/api/v1/me/closure", body);
        ben.namingAccount(world.ben);
        var staff = close(mira);
        var empty = ben.post("/api/v1/me/closure", Map.of("password", ""));
        var missing = ben.post("/api/v1/me/closure", Map.of());
        var tooLong = ben.post("/api/v1/me/closure", Map.of("password", "x".repeat(129)));
        var extra = ben.post("/api/v1/me/closure", Map.of("password", "x", "customerId", world.ana.toString()));

        assertThat(another.status()).isEqualTo(409);
        assertThat(type(another)).isEqualTo("different-account");
        assertThat(staff.status()).isEqualTo(403);
        for (var refused : new ApiSession.Answer[] {empty, missing, tooLong}) {
            assertThat(refused.status()).as(refused.body()).isEqualTo(400);
            assertThat(refused.json().get("errors").get(0).get("field").asString())
                    .isEqualTo("password");
        }
        assertThat(extra.status()).isEqualTo(400);
        assertThat(world.one("select count(*) from accounts where id in (?, ?, ?)", world.ana, world.ben, world.mira))
                .isEqualTo("3");
    }

    @Test
    @DisplayName("FR-21 a session from before a password reset can't close the account")
    void should_refuseAnEndedSession() {
        var ana = world.signIn(world.anaEmail);
        tx.executeWithoutResult(status -> accounts.bumpEpoch(world.ana));

        var answer = close(ana);

        assertThat(answer.status()).isEqualTo(401);
        assertThat(world.one("select count(*) from accounts where id = ?", world.ana))
                .isEqualTo("1");
    }

    @Test
    @DisplayName("FR-84 a link asked for before closing is dead, and its waiting email is not sent")
    void should_endLinks() {
        var ana = world.signIn(world.anaEmail);
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/password-resets", Map.of("email", world.anaEmail));
        org.awaitility.Awaitility.await()
                .atMost(Duration.ofSeconds(5))
                .until(() -> world.outbox().contains("RESET_PASSWORD PENDING"));

        assertThat(close(ana).status()).isEqualTo(204);

        assertThat(world.outbox()).containsExactlyInAnyOrder("RESET_PASSWORD SKIPPED", "ACCOUNT_CLOSED PENDING");
        assertThat(world.one("select count(*) from account_tokens")).isEqualTo("0");
    }

    @Test
    @DisplayName("ADR-001 a class row held by somebody else: 503 busy after three tries, and nothing changed")
    void should_answerBusy() throws Exception {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 4);
        var ana = world.signIn(world.anaEmail);
        book(ana, pots);
        var held = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from classes where id = ? for update")
                        .param(pots)
                        .query(UUID.class)
                        .single();
                held.countDown();
                try {
                    release.await(30, java.util.concurrent.TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();

            var answer = close(ana);
            release.countDown();
            holder.get();

            assertThat(answer.status()).as(answer.body()).isEqualTo(503);
            assertThat(type(answer)).isEqualTo("busy");
        }
        assertThat(world.one("select status from bookings where customer_id = ?", world.ana))
                .isEqualTo("CONFIRMED");
        assertThat(world.outbox()).containsExactly("BOOKING_CONFIRMED PENDING");
    }

    @Test
    @DisplayName("FR-84 other accounts and links that record the closed account as their actor keep their row, without"
            + " the id")
    void should_takeTheIdOutOfOtherAccountsAndLinks() {
        var ana = world.signIn(world.anaEmail);
        tx.executeWithoutResult(status -> {
            jdbc.sql("update accounts set created_by = ?, updated_by = ? where id = ?")
                    .params(world.ana, world.ana, world.ben)
                    .update();
            jdbc.sql("""
                            insert into account_tokens
                                (id, account_id, purpose, token_hash, expires_at, created_by, updated_by)
                            values (uuidv7(), ?, 'RESET_PASSWORD', sha256('actor-test'), now() + interval '1 hour',
                                    ?, ?)""").params(world.ben, world.ana, world.ana).update();
        });

        assertThat(close(ana).status()).isEqualTo(204);

        for (var table : new String[] {"accounts where id", "account_tokens where account_id"}) {
            assertThat(world.strings(
                            "select (created_by is null and updated_by is null)::text from " + table + " = ?",
                            world.ben))
                    .as(table)
                    .containsExactly("true");
        }
    }
}
