package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.TestAccounts;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-35: a signed-in user changes their password. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class PasswordChangeIT {

    private static final String CHANGE = "/api/v1/auth/password-change";
    private static final String NEW_PASSWORD = "a wheel and two bags of clay";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private String email;

    @BeforeEach
    void setUp() {
        accounts.reset();
        email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", true);
    }

    private ApiSession signIn(String address, String password) {
        var session = new ApiSession(client);
        var answer = session.login(address, password);
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return session;
    }

    private int signInStatus(String address, String password) {
        return new ApiSession(client).login(address, password).status();
    }

    private static ApiSession.Answer change(ApiSession session, String current, String next) {
        return session.post(CHANGE, Map.of("currentPassword", current, "newPassword", next));
    }

    private static void assertType(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    @Test
    @DisplayName(
            "AC-35.1 the other session ends, this one goes on under a new session id, and the new password signs in")
    void should_endOtherSessionsOnly() {
        var here = signIn(email, TestAccounts.PASSWORD);
        var there = signIn(email, TestAccounts.PASSWORD);
        var oldCookie = here.cookie("SESSION");

        var answer = change(here, TestAccounts.PASSWORD, NEW_PASSWORD);

        assertThat(answer.status()).as(answer.body()).isEqualTo(204);
        assertThat(here.get("/api/v1/auth/me").status()).isEqualTo(200);
        assertThat(here.cookie("SESSION")).isNotEqualTo(oldCookie);
        assertType(there.get("/api/v1/auth/me"), 401, "session-ended");
        var copy = new ApiSession(client);
        copy.setCookie("SESSION", oldCookie);
        assertThat(copy.get("/api/v1/auth/me").status()).isEqualTo(401);
        // The CSRF token stays: the next change from this page needs no new one.
        assertThat(change(here, NEW_PASSWORD, "one more long passphrase here").status())
                .isEqualTo(204);
        assertThat(signInStatus(email, TestAccounts.PASSWORD)).isEqualTo(401);
        assertThat(signInStatus(email, "one more long passphrase here")).isEqualTo(200);
    }

    @ParameterizedTest
    @EnumSource(
            value = Role.class,
            names = {"TEACHER", "ADMIN"})
    @DisplayName("SCR-16 staff change their password the same way")
    void should_workForStaff(Role role) {
        var staff = TestAccounts.uniqueEmail("mira");
        accounts.active(staff, "Mira Chen", role);
        var here = signIn(staff, TestAccounts.PASSWORD);

        assertThat(change(here, TestAccounts.PASSWORD, NEW_PASSWORD).status()).isEqualTo(204);
        assertThat(here.get("/api/v1/auth/me").status()).isEqualTo(200);
        assertThat(signInStatus(staff, NEW_PASSWORD)).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-35.2 a wrong current password changes nothing; the fifth wrong one locks, as at sign-in")
    void should_refuseAWrongPasswordAndLock() {
        var here = signIn(email, TestAccounts.PASSWORD);

        for (int i = 0; i < 5; i++) {
            var answer = change(here, "not the password at all", NEW_PASSWORD);
            assertType(answer, 422, "wrong-password");
            assertThat(answer.json().get("detail").asString()).isEqualTo("Your current password is incorrect.");
        }
        var locked = change(here, TestAccounts.PASSWORD, NEW_PASSWORD);

        assertType(locked, 422, "sign-in-locked");
        assertThat(locked.headers().getFirst("Retry-After")).isNotNull();
        assertThat(signInStatus(email, TestAccounts.PASSWORD)).isEqualTo(423);
        assertThat(here.get("/api/v1/auth/me").status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-22 the policy applies, before a try at the current password is spent; long passwords work")
    void should_applyThePolicy() {
        var here = signIn(email, TestAccounts.PASSWORD);

        for (var bad : new String[] {"short", "x".repeat(65)}) {
            var answer = change(here, "not the password at all", bad);
            assertType(answer, 400, "validation");
            assertThat(answer.json().get("errors").get(0).get("field").asString())
                    .isEqualTo("newPassword");
        }
        var emoji = "\uD83C\uDFFA".repeat(64);
        assertThat(change(here, TestAccounts.PASSWORD, emoji).status()).isEqualTo(204);
        assertThat(signInStatus(email, emoji)).isEqualTo(200);
        assertThat(change(here, emoji, NEW_PASSWORD).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("Without a session 401, without the CSRF token 403, and unknown properties 400 (no account id)")
    void should_refuseStrangers() {
        var visitor = new ApiSession(client).fetchCsrf();
        assertType(change(visitor, TestAccounts.PASSWORD, NEW_PASSWORD), 401, "unauthenticated");
        var here = signIn(email, TestAccounts.PASSWORD);
        assertType(
                here.post(
                        CHANGE,
                        Map.of(
                                "currentPassword",
                                TestAccounts.PASSWORD,
                                "newPassword",
                                NEW_PASSWORD,
                                "accountId",
                                UUID.randomUUID().toString())),
                400,
                "bad-request");
        here.setCookie("XSRF-TOKEN", "");
        var noToken = here.exchange(
                "POST",
                CHANGE,
                Map.of("currentPassword", TestAccounts.PASSWORD, "newPassword", NEW_PASSWORD),
                Map.of("X-XSRF-TOKEN", "wrong"));
        assertThat(noToken.status()).isEqualTo(403);
        assertThat(signInStatus(email, TestAccounts.PASSWORD)).isEqualTo(200);
    }

    @Test
    @DisplayName("Two sessions change the password at the same moment: one wins, the other's session has ended")
    void should_letOneOfTwoChangesWin() throws Exception {
        var first = signIn(email, TestAccounts.PASSWORD);
        var second = signIn(email, TestAccounts.PASSWORD);
        List<Supplier<ApiSession.Answer>> changes = List.of(
                () -> change(first, TestAccounts.PASSWORD, NEW_PASSWORD),
                () -> change(second, TestAccounts.PASSWORD, "one more long passphrase here"));

        var answers = new LockWaits(jdbc, tx).behindRowOf(email, changes);

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(204);
        assertType(answers.get(1), 401, "session-ended");
        assertThat(signInStatus(email, NEW_PASSWORD)).isEqualTo(200);
        assertThat(first.get("/api/v1/auth/me").status()).isEqualTo(200);
    }
}
