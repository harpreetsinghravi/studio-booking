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

/** US-16 end to end: confirmation links and new ones, on real HTTP and PostgreSQL. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class EmailConfirmationIT {

    private static final String CONFIRM = "/api/v1/auth/email-confirmations";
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
                .post(
                        "/api/v1/auth/sign-up",
                        Map.of("name", "Eve Novak", "email", email, "password", PASSWORD, "adultConfirmed", true));
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return email;
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession.Answer confirm(String token) {
        return visitor().post(CONFIRM, Map.of("token", token));
    }

    private ApiSession.Answer resend(ApiSession session, String token) {
        var answer = session.exchange("POST", RESEND, token == null ? null : Map.of("token", token));
        assertThat(answer.status()).as(answer.body()).isEqualTo(202);
        assertThat(answer.body()).isEmpty();
        return answer;
    }

    private void assertOutcome(ApiSession.Answer answer, String outcome) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("outcome").asString()).isEqualTo(outcome);
        assertThat(answer.json().get("purpose").asString()).isEqualTo("CONFIRM_EMAIL");
    }

    private static void assertProblem(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    private String statusOf(String email) {
        return tx.execute(status -> jdbc.sql("select status from accounts where email = :email")
                .param("email", email)
                .query(String.class)
                .single());
    }

    private int mails(String email) {
        return outbox.rowsTo(email).size();
    }

    @Test
    @DisplayName("AC-16.1 at 23 hours 59 minutes, and one second before 24 hours, the link confirms the account")
    void should_confirmWithinTheDay() {
        for (var age : List.of(Duration.ofMinutes(23 * 60 + 59), DAY.minusSeconds(1))) {
            clock.set(NINE);
            var email = signUp("eve");
            var token = outbox.latestToken(email);
            clock.set(NINE.plus(age));

            assertOutcome(confirm(token), "CONFIRMED");

            assertThat(statusOf(email)).isEqualTo("ACTIVE");
            assertThat(tx.<Object>execute(status -> jdbc.sql(
                                    "select email_confirmed_at = :at from accounts where email = :email")
                            .param("at", java.time.OffsetDateTime.ofInstant(NINE.plus(age), java.time.ZoneOffset.UTC))
                            .param("email", email)
                            .query(Boolean.class)
                            .single()))
                    .isEqualTo(true);
        }
    }

    @Test
    @DisplayName("AC-16.2 from 24 hours, and at 24:01, the link has expired, the account waits and a new link works")
    void should_expireAfterADay() {
        var email = signUp("eve");
        var token = outbox.latestToken(email);

        for (var age : List.of(DAY, DAY.plusSeconds(1), DAY.plusMinutes(1))) {
            clock.set(NINE.plus(age));
            assertProblem(confirm(token), 422, "link-expired");
            assertThat(statusOf(email)).isEqualTo("UNCONFIRMED");
        }

        resend(visitor(), token);
        assertThat(mails(email)).isEqualTo(2);
        assertOutcome(confirm(outbox.latestToken(email)), "CONFIRMED");
    }

    @Test
    @DisplayName("AC-16.3 after a second email the first link no longer works and the second confirms")
    void should_supersedeTheFirstLink() {
        var email = signUp("eve");
        var first = outbox.latestToken(email);
        resend(signedIn(email), null);
        var second = outbox.latestToken(email);
        assertThat(second).isNotEqualTo(first);

        assertProblem(confirm(first), 422, "link-superseded");
        assertThat(statusOf(email)).isEqualTo("UNCONFIRMED");

        assertOutcome(confirm(second), "CONFIRMED");
        assertThat(statusOf(email)).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("AC-16.4 the same link again, and any earlier one, says the email is already confirmed")
    void should_sayAlreadyConfirmed() {
        var email = signUp("eve");
        var first = outbox.latestToken(email);
        resend(visitor(), first);
        var second = outbox.latestToken(email);
        assertOutcome(confirm(second), "CONFIRMED");

        assertOutcome(confirm(second), "ALREADY_CONFIRMED");
        clock.set(NINE.plus(Duration.ofDays(30)));
        assertOutcome(confirm(second), "ALREADY_CONFIRMED");
        assertOutcome(confirm(first), "ALREADY_CONFIRMED");
    }

    @Test
    @DisplayName("FR-13 an unknown token, or a link made for something else, is not valid and changes nothing")
    void should_refuseOtherTokens() {
        assertProblem(confirm("A".repeat(43)), 422, "link-invalid");
        var email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", true);
        visitor().post("/api/v1/auth/password-resets", Map.of("email", email));
        org.awaitility.Awaitility.await().until(() -> mails(email) == 1);
        var reset = outbox.latestToken(email);

        assertProblem(confirm(reset), 422, "link-invalid");

        var other = signUp("eve");
        assertProblem(
                visitor()
                        .post(
                                "/api/v1/auth/password-sets",
                                Map.of("token", outbox.latestToken(other), "newPassword", "slip-cast-77-bowls")),
                422,
                "link-invalid");
        assertThat(statusOf(other)).isEqualTo("UNCONFIRMED");
    }

    @Test
    @DisplayName("FR-13 a missing, malformed or over-long token, or an extra property, is 400 on both operations")
    void should_validateTokens() {
        for (var url : List.of(CONFIRM, RESEND)) {
            for (var body : List.of(
                    "{\"token\":\"short\"}",
                    "{\"token\":\"" + "A".repeat(65) + "\"}",
                    "{\"token\":\"" + "!".repeat(43) + "\"}",
                    "{\"token\":\"" + "A".repeat(100_000) + "\"}",
                    "{\"token\":\"" + "A".repeat(43) + "\",\"email\":\"x@example.com\"}")) {
                assertThat(visitor().exchange("POST", url, body).status()).isEqualTo(400);
            }
        }
        assertThat(visitor().exchange("POST", CONFIRM, "{}").status()).isEqualTo(400);
    }

    @Test
    @DisplayName("FR-14 resend answers the same, and sends nothing, when there is nobody to send to")
    void should_answerAlikeAndSendNothing() {
        var confirmed = TestAccounts.uniqueEmail("done");
        accounts.customer(confirmed, "Ana Ruiz", true);
        var done = new ApiSession(client);
        done.login(confirmed, TestAccounts.PASSWORD);
        var email = signUp("eve");
        var token = outbox.latestToken(email);
        assertOutcome(confirm(token), "CONFIRMED");

        var shapes = new HashMap<String, String>();
        shapes.put("unknown token", shape(resend(visitor(), "A".repeat(43))));
        shapes.put("no session, no body", shape(resend(visitor(), null)));
        shapes.put("no session, empty object", shape(visitor().post(RESEND, Map.of())));
        shapes.put("confirmed, signed in", shape(resend(done, null)));
        shapes.put("confirmed, by token", shape(resend(visitor(), token)));

        assertThat(shapes.values().stream().distinct()).hasSize(1);
        assertThat(mails(email)).isEqualTo(1);
        assertThat(mails(confirmed)).isZero();
    }

    private static String shape(ApiSession.Answer answer) {
        return answer.status() + " " + answer.headers().getContentLength() + " " + answer.body();
    }

    @Test
    @DisplayName("NFR-12 five new links an hour per address, however asked for; the sixth request sends nothing")
    void should_limitResends() {
        var email = signUp("eve");
        var first = outbox.latestToken(email);
        var session = signedIn(email);
        for (int i = 0; i < 4; i++) {
            resend(session, null);
        }
        resend(visitor(), first);
        assertThat(mails(email)).as("sign-up's own email and five more").isEqualTo(6);

        resend(session, null);
        resend(visitor(), first);
        assertThat(mails(email)).isEqualTo(6);

        clock.set(NINE.plus(Duration.ofHours(1)));
        resend(visitor(), first);
        assertThat(mails(email)).isEqualTo(7);
    }

    @Test
    @DisplayName("FR-81 staff can neither use a confirmation link nor ask for one")
    void should_refuseStaff() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = new ApiSession(client);
        mira.login(email, TestAccounts.PASSWORD);

        assertProblem(mira.post(CONFIRM, Map.of("token", "A".repeat(43))), 403, "forbidden");
        assertProblem(mira.exchange("POST", RESEND, null), 403, "forbidden");
    }

    @Test
    @DisplayName("T-2 confirm and resend without a CSRF token are refused")
    void should_requireCsrf() {
        for (var url : List.of(CONFIRM, RESEND)) {
            assertProblem(new ApiSession(client).post(url, Map.of("token", "A".repeat(43))), 403, "csrf-token");
        }
    }

    @Test
    @DisplayName("K2 confirm and resend answer 503 busy while the account is held; the busy resend doesn't count")
    void should_answerBusy() throws Exception {
        var email = signUp("eve");
        var token = outbox.latestToken(email);
        var session = signedIn(email);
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

            assertProblem(confirm(token), 503, "busy");
            assertProblem(session.exchange("POST", RESEND, null), 503, "busy");

            release.countDown();
            holder.get();
        }
        assertThat(statusOf(email)).isEqualTo("UNCONFIRMED");
        for (int i = 0; i < 6; i++) {
            resend(session, null);
        }
        assertThat(mails(email)).as("all five places were still free").isEqualTo(6);
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(20, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
