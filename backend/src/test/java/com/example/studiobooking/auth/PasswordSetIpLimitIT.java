package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** A small per-IP limit of its own context: a password set by link ends the address's lock, never the IP's count. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=6")
class PasswordSetIpLimitIT {

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    PasswordResetRequests requests;

    @Test
    @DisplayName("NFR-12 FR-17 a password reset leaves the per-IP sign-in count as it was")
    void should_keepTheIpCount() throws Exception {
        var email = TestAccounts.uniqueEmail("ana");
        accounts.active(email, "Ana Ruiz", Role.TEACHER);
        var browser = new ApiSession(client).fetchCsrf();
        for (int i = 0; i < 6; i++) {
            browser.login(email, "wrong password, long enough");
        }
        assertThat(browser.post("/api/v1/auth/password-resets", Map.of("email", email))
                        .status())
                .isEqualTo(202);
        requests.whenIdle().get(10, TimeUnit.SECONDS);
        assertThat(browser.post(
                                "/api/v1/auth/password-sets",
                                Map.of("token", outbox.latestToken(email), "newPassword", "kiln-glaze-22xq"))
                        .status())
                .isEqualTo(204);

        var answer = browser.login(email, "kiln-glaze-22xq");

        assertThat(answer.status()).isEqualTo(429);
        assertThat(answer.json().get("type").asString()).endsWith("/rate-limited");
    }
}
