package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** US-17 and, with customer accounts, US-06 (OI-B13) and AC-06.7. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class CustomerSignInIT {

    private static final String RESETS = "/api/v1/auth/password-resets";
    private static final String SETS = "/api/v1/auth/password-sets";
    private static final String NEW_PASSWORD = "kiln-glaze-22xq";
    private static final String WRONG = "wrong password, long enough";
    private static final Instant NINE = Instant.parse("2027-01-12T09:00:00Z");

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    PasswordResetRequests requests;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(NINE);
    }

    @AfterEach
    void settle() throws Exception {
        idle();
        clock.reset();
    }

    private void idle() throws Exception {
        requests.whenIdle().get(10, TimeUnit.SECONDS);
    }

    private String customer(boolean confirmed) {
        var email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", confirmed);
        return email;
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private ApiSession.Answer signIn(String email, String password) {
        return new ApiSession(client).login(email, password);
    }

    private String requestLink(String email) throws Exception {
        assertThat(visitor().post(RESETS, Map.of("email", email)).status()).isEqualTo(202);
        idle();
        return outbox.latestToken(email);
    }

    private ApiSession.Answer set(String token, String password) {
        return visitor().post(SETS, Map.of("token", token, "newPassword", password));
    }

    @Test
    @DisplayName("AC-17.1 an Active customer signs in, in any letter case")
    void should_signACustomerIn() {
        var email = customer(true);
        var session = new ApiSession(client);

        var answer = session.login(email.toUpperCase(java.util.Locale.ROOT), TestAccounts.PASSWORD);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("role").asString()).isEqualTo("CUSTOMER");
        assertThat(answer.json().get("status").asString()).isEqualTo("ACTIVE");
        assertThat(session.get("/api/v1/auth/me").json().get("email").asString())
                .isEqualTo(email);
    }

    @Test
    @DisplayName(
            "AC-16.5 a stranger's sign-up gives no access, also after the link is opened; the chosen password does")
    void should_giveAStrangerNothing() {
        var email = TestAccounts.uniqueEmail("ana");
        var signUp = visitor()
                .post("/api/v1/auth/sign-up", Map.of("name", "Mallory", "email", email, "adultConfirmed", true));
        assertThat(signUp.status()).isEqualTo(201);
        var token = outbox.latestToken(email);

        // A mail scanner: the page loads and checks the link, nothing more.
        visitor().post("/api/v1/auth/link-checks", Map.of("token", token));
        visitor().post("/api/v1/auth/link-checks", Map.of("token", token));

        for (var guess : List.of("", TestAccounts.PASSWORD, NEW_PASSWORD, WRONG, WRONG)) {
            var refused = signIn(email, guess.isEmpty() ? "x" : guess);
            assertThat(refused.status()).isEqualTo(401);
            assertThat(refused.json().get("detail").asString()).isEqualTo("Email or password is incorrect.");
        }
        assertThat(signIn(email, NEW_PASSWORD).status()).as("locked (FR-17)").isEqualTo(423);
        var check = visitor().post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(check.json().get("state").asString()).isEqualTo("VALID");

        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(signIn(email, NEW_PASSWORD).status()).isEqualTo(200);
        assertThat(signIn(email, TestAccounts.PASSWORD).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("AC-17.2 AC-16.5 a refusal answers alike for an Active, an Unconfirmed and an unknown address")
    void should_refuseAlike() {
        var answers = List.of(customer(true), customer(false), TestAccounts.uniqueEmail("nobody")).stream()
                .map(email -> signIn(email, WRONG))
                .toList();

        assertThat(answers).allSatisfy(answer -> {
            assertThat(answer.status()).isEqualTo(401);
            assertThat(answer.json().get("detail").asString()).isEqualTo("Email or password is incorrect.");
        });
    }

    @Test
    @DisplayName("AC-17.3 after sign-out the session is gone")
    void should_signOut() {
        var session = new ApiSession(client);
        session.login(customer(true), TestAccounts.PASSWORD);

        assertThat(session.exchange("POST", "/api/v1/auth/logout", null).status())
                .isEqualTo(204);

        assertThat(session.get("/api/v1/auth/me").status()).isEqualTo(401);
    }

    @Test
    @DisplayName("AC-06.1 AC-06.3 a customer gets a 60-minute link; at 59 minutes it works and ends other sessions")
    void should_resetACustomersPassword() throws Exception {
        var email = customer(true);
        var other = new ApiSession(client);
        assertThat(other.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        var token = requestLink(email);
        var check = visitor().post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(check.json().get("expiresAt").asString()).isEqualTo("2027-01-12T10:00:00Z");
        clock.set(NINE.plus(Duration.ofMinutes(59)));

        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(other.get("/api/v1/auth/me").status()).isEqualTo(401);
        assertThat(signIn(email, TestAccounts.PASSWORD).status()).isEqualTo(401);
        assertThat(signIn(email, NEW_PASSWORD).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-06.2 AC-16.6 unknown, Unconfirmed and Active addresses get the same answer; unknown gets no email")
    void should_answerResetsAlike() throws Exception {
        var unconfirmed = customer(false);
        var unknown = TestAccounts.uniqueEmail("nobody");
        var active = customer(true);

        for (var email : List.of(unconfirmed, unknown, active)) {
            var answer = visitor().post(RESETS, Map.of("email", email));
            assertThat(answer.status()).isEqualTo(202);
            assertThat(answer.body()).isEmpty();
        }
        idle();

        assertThat(outbox.count()).isEqualTo(2);
        assertThat(outbox.rowsTo(active))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("template")).isEqualTo("RESET_PASSWORD"));
        assertThat(outbox.rowsTo(unconfirmed))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("template")).isEqualTo("CONFIRM_EMAIL"));
    }

    @Test
    @DisplayName("AC-16.6 a reset request before the link is used brings a new 24-hour link that replaces it")
    void should_sendANewSignUpLinkOnReset() throws Exception {
        var email = TestAccounts.uniqueEmail("eve");
        visitor().post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", email, "adultConfirmed", true));
        var first = outbox.latestToken(email);
        clock.set(NINE.plus(Duration.ofHours(2)));

        var second = requestLink(email);

        assertThat(second).isNotEqualTo(first);
        var check = visitor().post("/api/v1/auth/link-checks", Map.of("token", second));
        assertThat(check.json().get("purpose").asString()).isEqualTo("CONFIRM_EMAIL");
        assertThat(check.json().get("expiresAt").asString()).isEqualTo("2027-01-13T11:00:00Z");
        assertThat(set(first, NEW_PASSWORD).json().get("type").asString()).endsWith("/link-superseded");
        assertThat(set(second, NEW_PASSWORD).status()).isEqualTo(204);
        assertThat(signIn(email, NEW_PASSWORD).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-06.4 at 61 minutes a customer's link has expired")
    void should_expireACustomersLink() throws Exception {
        var token = requestLink(customer(true));
        clock.set(NINE.plus(Duration.ofMinutes(61)));

        var answer = set(token, NEW_PASSWORD);

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-expired");
    }

    @Test
    @DisplayName("AC-06.5 AC-06.6 a 14-character password is refused and keeps the link; a used link stays used")
    void should_useACustomersLinkOnce() throws Exception {
        var token = requestLink(customer(true));
        var tooShort = set(token, "q".repeat(14));
        assertThat(tooShort.status()).isEqualTo(400);
        assertThat(tooShort.json().get("errors").get(0).get("message").asString())
                .isEqualTo("Use at least 15 characters");
        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        var again = set(token, "slip-cast-77-bowls");

        assertThat(again.status()).isEqualTo(422);
        assertThat(again.json().get("type").asString()).endsWith("/link-used");
    }

    @Test
    @DisplayName("AC-06.7 a locked-out customer stays refused after asking for a link, and signs in once it is used")
    void should_endACustomersLock() throws Exception {
        var email = customer(true);
        for (int i = 0; i < 5; i++) {
            assertThat(signIn(email, WRONG).status()).isEqualTo(401);
        }
        var token = requestLink(email);
        assertThat(signIn(email, TestAccounts.PASSWORD).status()).isEqualTo(423);

        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(signIn(email, NEW_PASSWORD).status()).isEqualTo(200);
    }
}
