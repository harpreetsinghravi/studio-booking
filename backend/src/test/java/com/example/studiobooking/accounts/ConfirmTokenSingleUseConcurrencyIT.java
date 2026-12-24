package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * ADR-004: a sign-up link used by several requests at once, against a repeated sign-up and against a resend. The
 * account row lock serialises them.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ConfirmTokenSingleUseConcurrencyIT {

    private static final String PASSWORD = "kiln-glaze-22xq";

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
        clock.reset();
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private Supplier<ApiSession.Answer> post(String uri, Map<String, Object> body) {
        var session = visitor();
        return () -> session.post(uri, body);
    }

    private Supplier<ApiSession.Answer> use(String token) {
        return post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", PASSWORD));
    }

    private Supplier<ApiSession.Answer> signUp(String email) {
        return post("/api/v1/auth/sign-up", Map.of("name", "Race Runner", "email", email, "adultConfirmed", true));
    }

    private Supplier<ApiSession.Answer> resend(String token) {
        return post("/api/v1/auth/email-confirmations/resend", Map.of("token", token));
    }

    private String signedUp(String prefix) {
        var email = TestAccounts.uniqueEmail(prefix);
        assertThat(signUp(email).get().status()).isEqualTo(201);
        return email;
    }

    private String statusOf(String email) {
        return tx.execute(status -> jdbc.sql("select status from accounts where email = :email")
                .param("email", email)
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("AC-16.1 AC-16.4 four requests with one link: one sets the password, the rest are told it is used")
    void should_setOnce() throws Exception {
        for (int round = 0; round < 10; round++) {
            var email = signedUp("race" + round);
            var token = outbox.latestToken(email);

            var answers = LockWaits.together(
                    IntStream.range(0, 4).mapToObj(i -> use(token)).toList());

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactlyInAnyOrder(204, 422, 422, 422);
            assertThat(answers.stream().filter(answer -> answer.status() == 422))
                    .allSatisfy(answer ->
                            assertThat(answer.json().get("type").asString()).endsWith("/link-used"));
            assertThat(statusOf(email)).isEqualTo("ACTIVE");
        }
    }

    @Test
    @DisplayName("AC-15.6 a repeated sign-up behind the use of the link: the account is Active, the sign-up gets 409")
    void should_refuseTheSignUp_whenTheLinkIsUsedFirst() throws Exception {
        var email = signedUp("used-first");
        var token = outbox.latestToken(email);

        var answers = new LockWaits(jdbc, tx).behindRowOf(email, List.of(use(token), signUp(email)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 409);
        assertThat(statusOf(email)).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("AC-15.6 the use of the link behind a repeated sign-up finds the link replaced")
    void should_replaceTheLink_whenTheSignUpIsFirst() throws Exception {
        var email = signedUp("signup-first");
        var token = outbox.latestToken(email);

        var answers = new LockWaits(jdbc, tx).behindRowOf(email, List.of(signUp(email), use(token)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 422);
        assertThat(answers.get(1).json().get("type").asString()).endsWith("/link-superseded");
        assertThat(statusOf(email)).isEqualTo("UNCONFIRMED");
    }

    @Test
    @DisplayName("AC-15.6 a repeated sign-up and the use of the link at once: one of the two outcomes (x15)")
    void should_stayConsistent_whenSignUpAndUseRace() throws Exception {
        for (int round = 0; round < 15; round++) {
            var email = signedUp("unordered" + round);
            var token = outbox.latestToken(email);

            var answers = LockWaits.together(List.of(signUp(email), use(token)));

            if (answers.get(1).status() == 204) {
                assertThat(answers.get(0).status()).isEqualTo(409);
                assertThat(statusOf(email)).isEqualTo("ACTIVE");
            } else {
                assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 422);
                assertThat(statusOf(email)).isEqualTo("UNCONFIRMED");
            }
        }
    }

    @Test
    @DisplayName("AC-16.3 AC-16.4 resend and use of the link, each first and then unordered (x15)")
    void should_stayConsistent_whenResendAndUseRace() throws Exception {
        var locks = new LockWaits(jdbc, tx);
        var email = signedUp("resend-use-first");
        var token = outbox.latestToken(email);
        assertThat(locks.behindRowOf(email, List.of(use(token), resend(token))))
                .extracting(ApiSession.Answer::status)
                .containsExactly(204, 202);
        assertThat(outbox.rowsTo(email))
                .as("nothing more for a finished account")
                .hasSize(1);

        var other = signedUp("resend-first");
        var old = outbox.latestToken(other);
        assertThat(locks.behindRowOf(other, List.of(resend(old), use(old))))
                .extracting(ApiSession.Answer::status)
                .containsExactly(202, 422);
        assertThat(use(outbox.latestToken(other)).get().status()).isEqualTo(204);

        for (int round = 0; round < 15; round++) {
            var address = signedUp("resend" + round);
            var link = outbox.latestToken(address);

            var answers = LockWaits.together(List.of(resend(link), use(link)));

            assertThat(answers.get(0).status()).isEqualTo(202);
            var used = answers.get(1).status() == 204;
            assertThat(answers.get(1).status()).isIn(204, 422);
            assertThat(outbox.rowsTo(address)).hasSize(used ? 1 : 2);
            assertThat(statusOf(address)).isEqualTo(used ? "ACTIVE" : "UNCONFIRMED");
        }
    }
}
