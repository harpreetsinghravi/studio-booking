package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** ADR-008: every password the policy allows works, also above bcrypt's 72 bytes (FR-22, AC-03.2). */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class LongPasswordIT {

    /** 45 characters, over 72 bytes in UTF-8. */
    private static final String CYRILLIC = "гончарный круг и тёплая печь для глины и чай!";

    /** 20 characters, 80 bytes. */
    private static final String EMOJI = "🏺🔥🎨🌿🍂🌊🌙⭐🍎🍋🐢🐝🌵🍄🪴🧱🧵🪵🫖🥣";

    /** 64 characters, 256 bytes: the longest the policy allows, in the widest encoding. */
    private static final String LONGEST = "🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿"
            + "🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿🏺🔥🎨🌿";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private String invite() {
        var admin = TestAccounts.uniqueEmail("admin");
        accounts.active(admin, "Olu Adeyemi", Role.ADMIN);
        var session = new ApiSession(client);
        session.login(admin, TestAccounts.PASSWORD);
        var email = TestAccounts.uniqueEmail("long");
        assertThat(session.post(
                                "/api/v1/admin/staff-accounts",
                                Map.of("name", "Mira Chen", "email", email, "role", "TEACHER"))
                        .status())
                .isEqualTo(201);
        return email;
    }

    private String hashOf(String email) {
        return tx.execute(status -> jdbc.sql("select password_hash from accounts where email = :email")
                .param("email", email)
                .query(String.class)
                .single());
    }

    private ApiSession.Answer setPassword(String email, String password) {
        return new ApiSession(client)
                .fetchCsrf()
                .post(
                        "/api/v1/auth/password-sets",
                        Map.of("token", outbox.latestToken(email), "newPassword", password));
    }

    @ParameterizedTest
    @ValueSource(strings = {CYRILLIC, EMOJI, LONGEST})
    @DisplayName("AC-03.2 a passphrase over 72 bytes is accepted, signs in, and is never truncated")
    void should_acceptAndVerifyLongPasswords(String password) {
        assertThat(password.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(72);
        var email = invite();

        assertThat(setPassword(email, password).status()).isEqualTo(204);

        assertThat(hashOf(email)).startsWith("{bcrypt-sha256}");
        assertThat(new ApiSession(client).login(email, password).status()).isEqualTo(200);
        var lastCharacterChanged = password.substring(0, password.offsetByCodePoints(password.length(), -1)) + "?";
        assertThat(new ApiSession(client).login(email, lastCharacterChanged).status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("NFR-10 up to 72 bytes the stored form stays plain {bcrypt}")
    void should_keepBcryptForShortPasswords() {
        var email = invite();
        var seventyTwoBytes = "kiln-glaze-".repeat(6) + "abcdef";

        assertThat(setPassword(email, seventyTwoBytes.substring(0, 64)).status())
                .isEqualTo(204);

        assertThat(hashOf(email)).startsWith("{bcrypt}");
        assertThat(new ApiSession(client)
                        .login(email, seventyTwoBytes.substring(0, 64))
                        .status())
                .isEqualTo(200);
    }

    @Test
    @DisplayName("FR-16 a wrong password over 72 bytes answers like any wrong password, known address or not")
    void should_answerLongWrongPasswordsLikeAnyOther() {
        var email = TestAccounts.uniqueEmail("short");
        accounts.active(email, "Mira Chen", Role.TEACHER);

        for (var address : new String[] {email, TestAccounts.uniqueEmail("nobody")}) {
            var answer = new ApiSession(client).login(address, EMOJI);
            assertThat(answer.status()).isEqualTo(401);
            assertThat(answer.json().get("type").asString()).endsWith("/invalid-credentials");
        }
    }
}
