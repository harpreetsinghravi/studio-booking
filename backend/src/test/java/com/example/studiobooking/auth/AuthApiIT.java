package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/**
 * Session sign-in over real HTTP (cookies as a browser sees them): CSRF, rotation, eligibility, lockout, sign-out,
 * and the per-request account check (ADR-004 §5). The per-IP limit is raised here; ClientIpForgeryIT and
 * SignInServiceTest assert its default of 30.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class AuthApiIT {

    private static final String PASSWORD = TestAccounts.PASSWORD;

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @BeforeEach
    void setUp() {
        clock.reset();
    }

    private ApiSession browser() {
        return new ApiSession(client);
    }

    @Test
    @DisplayName("NFR-11 the CSRF endpoint is public and issues a readable cookie")
    void should_issueTheCsrfCookie() {
        var result = client.get().uri("/api/v1/auth/csrf").exchange().returnResult();

        assertThat(result.getStatus().value()).isEqualTo(204);
        var cookie = result.getResponseCookies().getFirst("XSRF-TOKEN");
        assertThat(cookie).isNotNull();
        assertThat(cookie.isHttpOnly()).as("the SPA must read it").isFalse();
        assertThat(cookie.getSameSite()).isEqualTo("Lax");
    }

    @Test
    @DisplayName("T-2 sign-in without a CSRF token is refused (login CSRF)")
    void should_refuseSignInWithoutCsrf() {
        var answer = browser().post("/api/v1/auth/login", Map.of("email", "x@example.com", "password", "x"));

        assertThat(answer.status()).isEqualTo(403);
        assertThat(answer.json().get("type").asString()).endsWith("/csrf-token");
    }

    @Test
    @DisplayName("FR-15 NFR-11 a teacher signs in: HttpOnly, SameSite and Secure session cookie, CSRF token rotated")
    void should_signInAndRotate() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var csrf = client.get().uri("/api/v1/auth/csrf").exchange().returnResult();
        var before = csrf.getResponseCookies().getFirst("XSRF-TOKEN").getValue();

        var login = client.post()
                .uri("/api/v1/auth/login")
                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                .cookie("XSRF-TOKEN", before)
                .header("X-XSRF-TOKEN", before)
                .body(Map.of("email", email.toUpperCase(), "password", PASSWORD))
                .exchange()
                .returnResult();

        assertThat(login.getStatus().value()).isEqualTo(200);
        var session = login.getResponseCookies().getFirst("SESSION");
        assertThat(session).isNotNull();
        assertThat(session.isHttpOnly()).isTrue();
        assertThat(session.isSecure()).isTrue();
        assertThat(session.getSameSite()).isEqualToIgnoringCase("Lax");
        assertThat(login.getResponseCookies().getFirst("XSRF-TOKEN").getValue())
                .as("the CSRF token is replaced at sign-in")
                .isNotEqualTo(before);
        var body = new String(login.getResponseBodyContent());
        assertThat(body)
                .contains("\"id\":\"" + id + "\"")
                .contains("\"role\":\"TEACHER\"")
                .contains("\"status\":\"ACTIVE\"")
                .doesNotContain("password");
        assertThat(jdbc.sql("select last_sign_in_at is not null from accounts where id = :id")
                        .param("id", id)
                        .query(Boolean.class)
                        .single())
                .as("activity data from day one (RULE-17)")
                .isTrue();
    }

    @Test
    @DisplayName("AC-02.2 a wrong password answers 'Email or password is incorrect.' and starts no session")
    void should_refuseAWrongPassword() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();

        var answer = browser.login(email, "not the password");

        assertThat(answer.status()).isEqualTo(401);
        assertThat(answer.json().get("detail").asString()).isEqualTo("Email or password is incorrect.");
        assertThat(answer.json().get("type").asString()).endsWith("/invalid-credentials");
        assertThat(browser.cookie("SESSION")).isNull();
        assertThat(browser.get("/api/v1/auth/me").status()).isEqualTo(401);
    }

    @Test
    @DisplayName("FR-16 unknown, Invited and Deactivated accounts get the same answer as a wrong password")
    void should_notRevealAccountState() {
        var invited = TestAccounts.uniqueEmail("invited");
        accounts.invited(invited, "Jo Park", Role.TEACHER);
        var gone = TestAccounts.uniqueEmail("gone");
        var goneId = accounts.active(gone, "Sam Cole", Role.TEACHER);
        accounts.setStatus(goneId, AccountStatus.DEACTIVATED);

        var wrong = browser().login(invited, PASSWORD);
        var unknown = browser().login("nobody@example.com", PASSWORD);
        var deactivated = browser().login(gone, PASSWORD);

        assertThat(wrong.status()).isEqualTo(401);
        assertThat(unknown.json().get("detail")).isEqualTo(wrong.json().get("detail"));
        assertThat(deactivated.status()).isEqualTo(401);
        assertThat(deactivated.json().get("detail")).isEqualTo(wrong.json().get("detail"));
    }

    @Test
    @DisplayName("FR-16 a control character in the email is a 400, not a database error that skips the count")
    void should_refuseControlCharactersInTheEmail() {
        var browser = browser().fetchCsrf();

        for (var email : new String[] {"mira\u0000@example.com", "mira\n@example.com"}) {
            var answer = browser.post("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD));

            assertThat(answer.status()).isEqualTo(400);
            assertThat(answer.json().get("type").asString()).endsWith("/validation");
            assertThat(answer.json().get("errors").get(0).get("field").asString())
                    .isEqualTo("email");
        }
    }

    @Test
    @DisplayName("FR-15 an Unconfirmed customer can sign in")
    void should_letAnUnconfirmedCustomerSignIn() {
        var email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", false);

        var answer = browser().login(email, PASSWORD);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("role").asString()).isEqualTo("CUSTOMER");
        assertThat(answer.json().get("status").asString()).isEqualTo("UNCONFIRMED");
    }

    @Test
    @DisplayName("AC-02.3 five failures lock the address: the right password is refused with the time to retry, "
            + "and works again 15 minutes later")
    void should_lockAfterFiveFailures() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var start = Instant.parse("2027-01-12T09:00:00Z");
        clock.set(start);
        var browser = browser();
        for (int i = 0; i < 5; i++) {
            assertThat(browser.login(email, "wrong " + i).status()).isEqualTo(401);
            clock.advance(Duration.ofMinutes(1));
        }

        var refused = browser.login(email, PASSWORD);

        assertThat(refused.status()).isEqualTo(423);
        assertThat(refused.json().get("type").asString()).endsWith("/sign-in-locked");
        assertThat(refused.json().get("retryAt").asString()).isEqualTo("2027-01-12T09:19:00Z");
        assertThat(refused.headers().getFirst("Retry-After")).isEqualTo("840");

        clock.set(start.plus(Duration.ofMinutes(19)).minusSeconds(1));
        assertThat(browser.login(email, PASSWORD).status()).isEqualTo(423);
        clock.set(start.plus(Duration.ofMinutes(19)));
        assertThat(browser.login(email, PASSWORD).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-16 an unknown address is locked after five failures exactly like a known one")
    void should_lockUnknownAddresses() {
        var email = TestAccounts.uniqueEmail("nobody");
        var browser = browser();
        for (int i = 0; i < 5; i++) {
            assertThat(browser.login(email, "x").status()).isEqualTo(401);
        }

        assertThat(browser.login(email, "x").status()).isEqualTo(423);
    }

    @Test
    @DisplayName("AC-02.4 signing out ends the session: the same cookie no longer works")
    void should_signOut() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();
        browser.login(email, PASSWORD);
        var oldSession = browser.cookie("SESSION");
        assertThat(browser.get("/api/v1/auth/me").status()).isEqualTo(200);

        assertThat(browser.post("/api/v1/auth/logout", null).status()).isEqualTo(204);

        var replay = browser();
        replay.setCookie("SESSION", oldSession);
        assertThat(replay.get("/api/v1/auth/me").status()).isEqualTo(401);
        assertThat(browser.get("/api/v1/admin/staff-accounts").status()).isEqualTo(401);
    }

    @Test
    @DisplayName("AC-02.6 nobody signed in: every staff and admin path asks to sign in (401, no data)")
    void should_askAnonymousVisitorsToSignIn() {
        var browser = browser();

        for (var uri : new String[] {"/api/v1/admin/staff-accounts", "/api/v1/staff/classes", "/api/v1/me/profile"}) {
            var answer = browser.get(uri);
            assertThat(answer.status()).as(uri).isEqualTo(401);
            assertThat(answer.json().get("type").asString()).endsWith("/unauthenticated");
        }
    }

    @Test
    @DisplayName("AC-02.5 FR-81 a customer is refused the staff area with no data, and teachers the admin area")
    void should_refuseTheWrongRole() {
        var customer = TestAccounts.uniqueEmail("ana");
        accounts.customer(customer, "Ana Ruiz", true);
        var teacher = TestAccounts.uniqueEmail("mira");
        accounts.active(teacher, "Mira Chen", Role.TEACHER);

        var ana = browser();
        ana.login(customer, PASSWORD);
        var mira = browser();
        mira.login(teacher, PASSWORD);

        assertThat(ana.get("/api/v1/staff/classes").status()).isEqualTo(403);
        assertThat(ana.get("/api/v1/admin/staff-accounts").status()).isEqualTo(403);
        assertThat(mira.get("/api/v1/admin/staff-accounts").status()).isEqualTo(403);
        assertThat(mira.get("/api/v1/me/profile").status())
                .as("a teacher has no customer area")
                .isEqualTo(403);
        assertThat(mira.get("/api/v1/nothing-here").status())
                .as("deny by default")
                .isEqualTo(403);
    }

    @Test
    @DisplayName("FR-79 a role change applies from the very next request, with no new sign-in")
    void should_reloadTheRole() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();
        browser.login(email, PASSWORD);
        assertThat(browser.get("/api/v1/admin/staff-accounts").status()).isEqualTo(403);

        accounts.setRole(id, Role.ADMIN);

        assertThat(browser.get("/api/v1/admin/staff-accounts").status()).isEqualTo(200);
        assertThat(browser.get("/api/v1/auth/me").json().get("role").asString()).isEqualTo("ADMIN");

        accounts.setRole(id, Role.TEACHER);

        assertThat(browser.get("/api/v1/admin/staff-accounts").status()).isEqualTo(403);
    }

    @Test
    @DisplayName("FR-21 FR-77 a changed session epoch ends the session: 401 session-ended")
    void should_endSessionsWhenTheEpochChanges() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();
        browser.login(email, PASSWORD);

        accounts.bumpEpoch(id);

        var answer = browser.get("/api/v1/auth/me");
        assertThat(answer.status()).isEqualTo(401);
        assertThat(answer.json().get("type").asString()).endsWith("/session-ended");
    }

    @Test
    @DisplayName("FR-77 a deactivated account's open session ends on its next request")
    void should_endSessionsOfDeactivatedAccounts() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();
        browser.login(email, PASSWORD);

        accounts.setStatus(id, AccountStatus.DEACTIVATED);

        assertThat(browser.get("/api/v1/auth/me").json().get("type").asString()).endsWith("/session-ended");
    }

    @Test
    @DisplayName("NFR-11 the session ends 12 hours after sign-in: valid 1 second before, over 1 second after")
    void should_endTheSessionAfterTwelveHours() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var start = Instant.parse("2027-01-12T09:00:00Z");
        clock.set(start);
        var browser = browser();
        browser.login(email, PASSWORD);

        clock.set(start.plus(Duration.ofHours(12)).minusSeconds(1));
        assertThat(browser.get("/api/v1/auth/me").status()).isEqualTo(200);

        clock.set(start.plus(Duration.ofHours(12)).plusSeconds(1));
        var answer = browser.get("/api/v1/auth/me");
        assertThat(answer.status()).isEqualTo(401);
        assertThat(answer.json().get("type").asString()).endsWith("/session-ended");
    }

    @Test
    @DisplayName("FR-15 signing in while signed in gives a new session for the new person and ends the old one")
    void should_replaceTheSessionOnASecondSignIn() {
        var mira = TestAccounts.uniqueEmail("mira");
        var olu = TestAccounts.uniqueEmail("olu");
        accounts.active(mira, "Mira Chen", Role.TEACHER);
        var oluId = accounts.active(olu, "Olu Adeyemi", Role.ADMIN);
        var browser = browser();
        assertThat(browser.login(mira, PASSWORD).status()).isEqualTo(200);
        var first = browser.cookie("SESSION");

        assertThat(browser.login(olu, PASSWORD).status()).isEqualTo(200);

        assertThat(browser.cookie("SESSION")).isNotEqualTo(first);
        assertThat(browser.get("/api/v1/auth/me").json().get("id").asString()).isEqualTo(oluId.toString());
        var replayed = browser();
        replayed.setCookie("SESSION", first);
        assertThat(replayed.get("/api/v1/auth/me").status()).isEqualTo(401);
    }

    @Test
    @DisplayName(
            "NFR-11 after a session ended, signing in again still works (public endpoints see an anonymous caller)")
    void should_allowSignInAfterASessionEnded() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = browser();
        browser.login(email, PASSWORD);
        accounts.bumpEpoch(id);

        assertThat(browser.get("/api/v1/studio").status()).isEqualTo(200);
        assertThat(browser.login(email, PASSWORD).status()).isEqualTo(200);
        assertThat(browser.get("/api/v1/auth/me").status()).isEqualTo(200);
    }

    @Test
    @DisplayName("NFR-16 unauthenticated answers carry the caller's correlation id, and bad ids are replaced")
    void should_carryCorrelationIds() {
        var good = client.get()
                .uri("/api/v1/auth/me")
                .header("X-Correlation-Id", "test-123")
                .exchange()
                .returnResult();
        assertThat(good.getResponseHeaders().getFirst("X-Correlation-Id")).isEqualTo("test-123");
        assertThat(new String(good.getResponseBodyContent())).contains("\"correlationId\":\"test-123\"");

        var bad = client.get()
                .uri("/api/v1/auth/me")
                .header("X-Correlation-Id", "bad id <script>" + "x".repeat(80))
                .exchange()
                .returnResult();
        assertThat(bad.getResponseHeaders().getFirst("X-Correlation-Id")).matches("[0-9a-f-]{36}");
    }

    @Test
    @DisplayName("T-3 an unknown property in a request body is refused with 400 bad-request")
    void should_rejectUnknownProperties() {
        var browser = browser().fetchCsrf();

        var answer =
                browser.post("/api/v1/auth/login", Map.of("email", "a@example.com", "password", "x", "role", "ADMIN"));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("type").asString()).endsWith("/bad-request");
    }

    @Test
    @DisplayName("NFR-29 the API marks every kind of answer noindex: 200, 401, 403 and 404")
    void should_markEveryAnswerNoindex() {
        var email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", true);
        var browser = browser();
        browser.login(email, PASSWORD);

        assertThat(browser.get("/api/v1/studio").headers().getFirst("X-Robots-Tag"))
                .isEqualTo("noindex");
        assertThat(browser().get("/api/v1/auth/me").headers().getFirst("X-Robots-Tag"))
                .isEqualTo("noindex");
        assertThat(browser.get("/api/v1/admin/staff-accounts").headers().getFirst("X-Robots-Tag"))
                .isEqualTo("noindex");
        assertThat(client.get()
                        .uri("/no-such-page")
                        .exchange()
                        .returnResult()
                        .getResponseHeaders()
                        .getFirst("X-Robots-Tag"))
                .isEqualTo("noindex");
    }

    @Test
    @DisplayName("NFR-05 several sign-ins of one account at the same moment all succeed (no stale-version failure)")
    void should_allowConcurrentSignInsOfOneAccount() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var sessions = java.util.stream.IntStream.range(0, 8)
                .mapToObj(i -> new ApiSession(client).fetchCsrf())
                .toList();
        var go = new java.util.concurrent.CountDownLatch(1);

        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(8)) {
            var futures = sessions.stream()
                    .map(session -> pool.submit(() -> {
                        go.await();
                        return session.post("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                                .status();
                    }))
                    .toList();
            go.countDown();
            for (var future : futures) {
                assertThat(future.get()).isEqualTo(200);
            }
        }
    }
}
