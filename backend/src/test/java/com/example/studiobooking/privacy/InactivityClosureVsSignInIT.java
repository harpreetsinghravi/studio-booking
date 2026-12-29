package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.bookFor;
import static com.example.studiobooking.privacy.RetentionWorld.at;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The daily run against somebody who becomes active at the same moment. The order is forced: the test holds the
 * account's row, the activity and then the run queue for it, or the other way round, and the test lets go. The run has
 * already listed the account as due when it starts to wait, so only its second look under the lock can save it.
 */
@HttpIntegrationTest
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.closure-log.dir=target/closure-log-race"})
class InactivityClosureVsSignInIT {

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

    @Autowired
    DailyRun dailyRun;

    @Autowired
    Outbox outbox;

    private PrivacyWorld world;
    private RetentionWorld retention;
    private LockWaits locks;

    @BeforeEach
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        retention = new RetentionWorld(world, dailyRun, clock);
        locks = new LockWaits(jdbc, tx);
        retention.active(world.ben, "2028-06-01T10:00");
        retention.active(world.ana, "2027-02-01T02:00");
    }

    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    private void due() {
        retention.warned(world.ana, "2029-01-01T03:00", "2029-01-31T03:00");
        clock.set(at("2029-01-31T03:00"));
    }

    private Supplier<Object> run() {
        return () -> dailyRun.runIfDue().orElseThrow();
    }

    private Supplier<Object> signIn() {
        var session = new ApiSession(client).fetchCsrf();
        return () ->
                session.post("/api/v1/auth/login", Map.of("email", world.anaEmail, "password", TestAccounts.PASSWORD));
    }

    private static int status(Object answer) {
        return ((ApiSession.Answer) answer).status();
    }

    private static DailyRun.Report report(Object answer) {
        return (DailyRun.Report) answer;
    }

    @Test
    @DisplayName("AC-39.3 a sign-in that commits as the closure step reaches the account: the account survives")
    void should_keepWhoSignsInFirst() throws Exception {
        due();

        var answers = locks.behindRowOf(world.anaEmail, List.of(signIn(), run()));

        assertThat(status(answers.get(0))).isEqualTo(200);
        assertThat(report(answers.get(1)).failures()).isEmpty();
        assertThat(report(answers.get(1)).count("close")).isZero();
        assertThat(retention.exists(world.ana)).isTrue();
        assertThat(retention.warning(world.ana)).isEqualTo("none");
        assertThat(world.outbox()).isEmpty();
    }

    @Test
    @DisplayName("The closure first: the sign-in behind it is refused like any wrong one, never a session or a 500")
    void should_refuseASignInBehindTheRun() throws Exception {
        due();

        var answers = locks.behindRowOf(world.anaEmail, List.of(run(), signIn()));

        assertThat(report(answers.get(0)).count("close")).isEqualTo(1);
        assertThat(status(answers.get(1))).isEqualTo(401);
        assertThat(retention.exists(world.ana)).isFalse();
    }

    @Test
    @DisplayName("AC-39.5 a booking by staff that commits as the closure step reaches the account: kept, and booked")
    void should_keepWhoIsBookedFirst() throws Exception {
        var pots = world.aClass("Pinch pots", "2029-02-03T10:00", 2);
        due();
        var mira = world.signIn(world.miraEmail);

        var answers = locks.behindRowOf(world.anaEmail, List.of(() -> bookFor(mira, pots, world.ana), run()));

        assertThat(status(answers.get(0))).isEqualTo(201);
        assertThat(report(answers.get(1)).count("close")).isZero();
        assertThat(retention.exists(world.ana)).isTrue();
        assertThat(world.one("select status from bookings")).isEqualTo("CONFIRMED");
    }

    @Test
    @DisplayName("A sign-in that commits as the warning step reaches the account: no warning")
    void should_notWarnWhoSignsInFirst() throws Exception {
        clock.set(at("2029-01-01T03:00"));

        var answers = locks.behindRowOf(world.anaEmail, List.of(signIn(), run()));

        assertThat(report(answers.get(1)).failures()).isEmpty();
        assertThat(report(answers.get(1)).count("warn")).isZero();
        assertThat(retention.warning(world.ana)).isEqualTo("none");
        assertThat(world.outbox()).isEmpty();
    }

    @Test
    @DisplayName("AC-39.4 a repeated sign-up that commits as the deletion step reaches the account: it stays")
    void should_keepWhoSignsUpAgainFirst() throws Exception {
        var email = "eve.novak@example.com";
        var eve = accounts.customer(email, "Eve Novak", false);
        tx.executeWithoutResult(status -> jdbc.sql("update accounts set adult_confirmed_at = :at where id = :id")
                .param("at", OffsetDateTime.ofInstant(at("2027-01-04T03:00"), ZoneOffset.UTC))
                .param("id", eve)
                .update());
        retention.active(world.ana, "2027-01-04T10:00");
        clock.set(at("2027-01-11T03:00"));
        var session = new ApiSession(client).fetchCsrf();
        Supplier<Object> signUp = () -> session.post(
                "/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", email, "adultConfirmed", true));

        var answers = locks.behindRowOf(email, List.of(signUp, run()));

        assertThat(status(answers.get(0))).isEqualTo(201);
        assertThat(report(answers.get(1)).count("unconfirmed")).isZero();
        assertThat(retention.exists(eve)).isTrue();
        assertThat(world.outbox()).containsExactly("CONFIRM_EMAIL PENDING");
    }

    @Test
    @DisplayName("Two runs at once: one does the work, the other nothing; one warning")
    void should_warnOnce() throws Exception {
        clock.set(at("2029-01-01T03:00"));
        for (int round = 0; round < 5; round++) {
            retention.forgetRuns();
            retention.active(world.ana, "2027-02-01T02:00");
            tx.executeWithoutResult(
                    status -> jdbc.sql("delete from email_outbox").update());

            LockWaits.together(List.<Supplier<Object>>of(() -> dailyRun.runIfDue(), () -> dailyRun.runIfDue()));

            assertThat(world.outbox()).containsExactly("DELETION_WARNING PENDING");
        }
    }

    @Test
    @DisplayName("A booking and a sign-in of a warned account both clear it, whoever comes first")
    void should_clearFromBoth() throws Exception {
        var pots = world.aClass("Pinch pots", "2029-02-03T10:00", 2);
        due();
        var mira = world.signIn(world.miraEmail);
        UUID ana = world.ana;

        var answers = locks.behindRowOf(world.anaEmail, List.of(signIn(), () -> bookFor(mira, pots, ana)));

        assertThat(answers).extracting(InactivityClosureVsSignInIT::status).containsExactly(200, 201);
        assertThat(retention.warning(ana)).isEqualTo("none");
    }
}
