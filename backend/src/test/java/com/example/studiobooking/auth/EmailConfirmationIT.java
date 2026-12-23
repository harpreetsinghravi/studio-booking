package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
 * US-16 end to end: sign-up links and new ones, on real HTTP and PostgreSQL.
 * The hourly limits: ConfirmationEmailLimitIT.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class EmailConfirmationIT {

    private static final String SETS = "/api/v1/auth/password-sets";
    private static final String CHECKS = "/api/v1/auth/link-checks";
    private static final String RESEND = "/api/v1/auth/email-confirmations/resend";
    private static final String PASSWORD = "kiln-glaze-22xq";
    private static final Instant NINE = Instant.parse("2027-01-12T09:00:00Z");
    private static final Duration DAY = Duration.ofHours(24);

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(NINE);
    }

    @AfterEach
    void settle() {
        clock.reset();
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private String signUp(String prefix) {
        var email = TestAccounts.uniqueEmail(prefix);
        var answer = visitor()
                .post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", email, "adultConfirmed", true));
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return email;
    }

    private ApiSession.Answer set(String token) {
        return visitor().post(SETS, Map.of("token", token, "newPassword", PASSWORD));
    }

    private ApiSession.Answer check(String token) {
        var answer = visitor().post(CHECKS, Map.of("token", token));
        assertThat(answer.status()).isEqualTo(200);
        return answer;
    }

    private ApiSession.Answer resend(ApiSession session, String token) {
        var answer = session.post(RESEND, Map.of("token", token));
        assertThat(answer.status()).as(answer.body()).isEqualTo(202);
        assertThat(answer.body()).isEmpty();
        return answer;
    }

    private static void assertProblem(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    private static void assertState(ApiSession.Answer check, String state) {
        assertThat(check.json().get("state").asString()).isEqualTo(state);
        assertThat(check.json().has("email"))
                .as("only a valid link names an address")
                .isEqualTo("VALID".equals(state));
    }

    private Map<String, Object> row(String email) {
        return tx.execute(status -> jdbc.sql("select * from accounts where email = :email")
                .param("email", email)
                .query()
                .singleRow());
    }

    private int mails(String email) {
        return outbox.rowsTo(email).size();
    }

    @Test
    @DisplayName("AC-16.1 at 23:59, and one second before 24 hours, the password activates and dates the 18+ line")
    void should_activateWithinTheDay() {
        for (var age : List.of(Duration.ofMinutes(23 * 60 + 59), DAY.minusSeconds(1))) {
            clock.set(NINE);
            var email = signUp("eve");
            var token = outbox.latestToken(email);
            clock.set(NINE.plus(age));
            assertState(check(token), "VALID");
            assertThat(check(token).json().get("email").asString()).isEqualTo(email);
            assertThat(row(email)).as("opening the link changes nothing").containsEntry("status", "UNCONFIRMED");

            var session = visitor();
            var answer = session.post(SETS, Map.of("token", token, "newPassword", PASSWORD));

            assertThat(answer.status()).as(answer.body()).isEqualTo(204);
            assertThat(session.get("/api/v1/auth/me").status())
                    .as("no session starts")
                    .isEqualTo(401);
            assertThat(row(email)).containsEntry("status", "ACTIVE");
            assertThat(row(email).get("password_hash").toString())
                    .startsWith("{")
                    .doesNotContain(PASSWORD);
            var set = java.time.OffsetDateTime.ofInstant(NINE.plus(age), java.time.ZoneOffset.UTC);
            assertThat(tx.<Object>execute(status -> jdbc.sql("""
                                    select adult_confirmed_at = :at and email_confirmed_at = :at
                                    from accounts where email = :email""")
                            .param("at", set)
                            .param("email", email)
                            .query(Boolean.class)
                            .single()))
                    .isEqualTo(true);
            assertThat(new ApiSession(client).login(email, PASSWORD).status()).isEqualTo(200);
        }
    }

    @Test
    @DisplayName("AC-16.1 a password that breaks the policy is refused and doesn't use up the link")
    void should_keepTheLinkAfterABadPassword() {
        var email = signUp("eve");
        var token = outbox.latestToken(email);

        for (var bad : List.of("q".repeat(14), "q".repeat(65), "password1234567")) {
            assertThat(visitor()
                            .post(SETS, Map.of("token", token, "newPassword", bad))
                            .status())
                    .isEqualTo(400);
        }

        assertThat(row(email)).containsEntry("status", "UNCONFIRMED").containsEntry("password_hash", null);
        assertThat(set(token).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-16.2 from 24 hours, and at 24:01, the link has expired, the account waits and a new link works")
    void should_expireAfterADay() {
        var email = signUp("eve");
        var token = outbox.latestToken(email);

        for (var age : List.of(DAY, DAY.plusSeconds(1), DAY.plusMinutes(1))) {
            clock.set(NINE.plus(age));
            assertState(check(token), "EXPIRED");
            assertProblem(set(token), 422, "link-expired");
            assertThat(row(email)).containsEntry("status", "UNCONFIRMED");
        }

        resend(visitor(), token);
        assertThat(mails(email)).isEqualTo(2);
        assertThat(set(outbox.latestToken(email)).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-16.3 after a second email the first link says it was replaced and the second works")
    void should_supersedeTheFirstLink() {
        var email = signUp("eve");
        var first = outbox.latestToken(email);
        resend(visitor(), first);
        var second = outbox.latestToken(email);
        assertThat(second).isNotEqualTo(first);

        assertState(check(first), "SUPERSEDED");
        assertProblem(set(first), 422, "link-superseded");
        assertThat(row(email)).containsEntry("status", "UNCONFIRMED");

        assertThat(set(second).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-16.4 the same link again, and any earlier one, says it was used: the account is ready")
    void should_sayUsed() {
        var email = signUp("eve");
        var first = outbox.latestToken(email);
        resend(visitor(), first);
        var second = outbox.latestToken(email);
        assertThat(set(second).status()).isEqualTo(204);
        var hash = row(email).get("password_hash");

        for (var at : List.of(NINE, NINE.plus(Duration.ofDays(30)))) {
            clock.set(at);
            for (var token : List.of(first, second)) {
                assertState(check(token), "USED");
                assertThat(check(token).json().get("purpose").asString()).isEqualTo("CONFIRM_EMAIL");
                assertProblem(
                        visitor().post(SETS, Map.of("token", token, "newPassword", "slip-cast-77-bowls")),
                        422,
                        "link-used");
            }
        }

        assertThat(row(email).get("password_hash")).isEqualTo(hash);
    }

    @Test
    @DisplayName("FR-13 a missing, malformed or over-long token, or an extra property, is 400 on a resend")
    void should_validateTokens() {
        for (var body : List.of(
                "{}",
                "{\"token\":null}",
                "{\"token\":\"short\"}",
                "{\"token\":\"" + "A".repeat(65) + "\"}",
                "{\"token\":\"" + "!".repeat(43) + "\"}",
                "{\"token\":\"" + "A".repeat(100_000) + "\"}",
                "{\"token\":\"" + "A".repeat(43) + "\",\"email\":\"x@example.com\"}")) {
            assertThat(visitor().exchange("POST", RESEND, body).status()).isEqualTo(400);
        }
        assertThat(visitor().exchange("POST", RESEND, null).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("FR-14 resend answers the same, and sends nothing, when there is nobody to send to")
    void should_answerAlikeAndSendNothing() throws Exception {
        var active = TestAccounts.uniqueEmail("done");
        accounts.customer(active, "Ana Ruiz", true);
        visitor().post("/api/v1/auth/password-resets", Map.of("email", active));
        org.awaitility.Awaitility.await().until(() -> mails(active) == 1);
        var reset = outbox.latestToken(active);
        var email = signUp("eve");
        var token = outbox.latestToken(email);
        assertThat(set(token).status()).isEqualTo(204);

        var shapes = new HashMap<String, String>();
        shapes.put("unknown token", shape(resend(visitor(), "A".repeat(43))));
        shapes.put("finished, by its sign-up link", shape(resend(visitor(), token)));
        shapes.put("a reset link", shape(resend(visitor(), reset)));

        assertThat(shapes.values().stream().distinct()).hasSize(1);
        assertThat(mails(email)).isEqualTo(1);
        assertThat(mails(active)).isEqualTo(1);
    }

    private static String shape(ApiSession.Answer answer) {
        return answer.status() + " " + answer.headers().getContentLength() + " " + answer.body();
    }

    @Test
    @DisplayName("FR-81 staff can't ask for a sign-up link")
    void should_refuseStaff() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = new ApiSession(client);
        mira.login(email, TestAccounts.PASSWORD);

        assertProblem(mira.post(RESEND, Map.of("token", "A".repeat(43))), 403, "forbidden");
    }

    @Test
    @DisplayName("T-2 a resend without a CSRF token is refused")
    void should_requireCsrf() {
        assertProblem(new ApiSession(client).post(RESEND, Map.of("token", "A".repeat(43))), 403, "csrf-token");
    }

    @Test
    @DisplayName("K2 setting the password and a resend answer 503 busy while the account is held")
    void should_answerBusy() throws Exception {
        var email = signUp("eve");
        var token = outbox.latestToken(email);
        var locked = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from accounts where email = :email for update")
                        .param("email", email)
                        .query(java.util.UUID.class)
                        .single();
                locked.countDown();
                await(release);
            }));
            assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

            assertProblem(set(token), 503, "busy");
            assertProblem(visitor().post(RESEND, Map.of("token", token)), 503, "busy");

            release.countDown();
            holder.get();
        }
        assertThat(row(email)).containsEntry("status", "UNCONFIRMED");
        assertThat(mails(email)).isEqualTo(1);
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(20, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
