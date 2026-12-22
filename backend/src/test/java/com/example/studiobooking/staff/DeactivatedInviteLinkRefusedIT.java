package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * OI-4: an invitation link never activates an account that was deactivated, and the answer doesn't send its holder
 * looking for a newer email (R-7).
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class DeactivatedInviteLinkRefusedIT {

    private static final String BASE = "/api/v1/admin/staff-accounts";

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

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession admin() {
        var email = TestAccounts.uniqueEmail("olu");
        accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        return signedIn(email);
    }

    private static ApiSession.Answer changeRole(ApiSession session, UUID id, String role, String ifMatch) {
        return session.exchange(
                "PUT",
                BASE + "/" + id + "/role",
                Map.of("role", role),
                ifMatch == null ? Map.of() : Map.of("If-Match", ifMatch));
    }

    private static ApiSession.Answer deactivate(ApiSession session, UUID id) {
        return session.exchange("POST", BASE + "/" + id + "/deactivate", null);
    }

    @Test
    @DisplayName("FR-77 the set-password link of a deactivated invitation is refused and activates nothing")
    void should_refuseTheOldLink() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("jo");
        var created = olu.post(BASE, Map.of("name", "Jo Park", "email", email, "role", "ADMIN"));
        var token = outbox.latestToken(email);
        var id = UUID.fromString(created.json().get("id").asString());
        assertThat(deactivate(olu, id).status()).isEqualTo(200);
        var visitor = new ApiSession(client).fetchCsrf();

        var check = visitor.post("/api/v1/auth/link-checks", Map.of("token", token));
        var answer =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "kiln-glaze-22xq"));

        assertThat(check.json().get("state").asString()).isEqualTo("INVALID");
        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-invalid");
        assertThat(accounts.statusOf(id)).isEqualTo("DEACTIVATED");
    }
}
