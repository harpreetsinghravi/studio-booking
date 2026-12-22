package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.client.RestTestClient;

/** A database outage during the per-request account check is a server error, not "you may not do this". */
@HttpIntegrationTest
class AccountLookupFailureIT {

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @MockitoSpyBean
    SessionAccounts sessionAccounts;

    @Test
    @DisplayName("NFR-16 a failed account lookup answers a 500 problem with the correlation id, and keeps the session")
    void should_answerAServerError() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var browser = new ApiSession(client);
        browser.login(email, TestAccounts.PASSWORD);
        doThrow(new DataAccessResourceFailureException("database is down"))
                .when(sessionAccounts)
                .find(any());

        var answer = browser.get("/api/v1/auth/me");

        assertThat(answer.status()).isEqualTo(500);
        assertThat(answer.json().get("type").asString()).endsWith("/internal-error");
        assertThat(answer.json().get("correlationId").asString())
                .isEqualTo(answer.headers().getFirst("X-Correlation-Id"));
        // Written from inside the security chain, so it carries the same headers as every other API answer.
        assertThat(answer.headers().getCacheControl()).contains("no-store");
        assertThat(answer.headers().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(answer.headers().getFirst("X-Frame-Options")).isEqualTo("DENY");
        assertThat(answer.headers().getFirst("Content-Security-Policy"))
                .isEqualTo("default-src 'none'; frame-ancestors 'none'");

        org.mockito.Mockito.reset(sessionAccounts);
        assertThat(browser.get("/api/v1/auth/me").status()).isEqualTo(200);
    }
}
