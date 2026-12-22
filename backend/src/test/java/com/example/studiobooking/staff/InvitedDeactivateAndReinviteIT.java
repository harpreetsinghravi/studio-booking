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

/** OI-4: an expired or mistaken invitation is replaced by deactivating it and inviting the address again. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class InvitedDeactivateAndReinviteIT {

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
    @DisplayName("FR-77 FR-76 deactivating an Invited account frees its address for a new invitation")
    void should_reinviteTheSameAddress() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("jo");
        var first = olu.post(BASE, Map.of("name", "Jo Park", "email", email, "role", "TEACHER"));
        var oldToken = outbox.latestToken(email);
        var id = UUID.fromString(first.json().get("id").asString());

        assertThat(deactivate(olu, id).status()).isEqualTo(200);
        var second = olu.post(BASE, Map.of("name", "Jo Park", "email", email, "role", "TEACHER"));

        assertThat(second.status()).isEqualTo(201);
        assertThat(second.json().get("id").asString()).isNotEqualTo(id.toString());
        var visitor = new ApiSession(client).fetchCsrf();
        var newToken = tx.execute(status -> outbox.latestToken(email));
        assertThat(newToken).isNotEqualTo(oldToken);
        var old = visitor.post("/api/v1/auth/link-checks", Map.of("token", oldToken));
        assertThat(old.json().get("state").asString()).isEqualTo("INVALID");
        var refused =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", oldToken, "newPassword", "kiln-glaze-22xq"));
        assertThat(refused.status()).isEqualTo(422);
        assertThat(refused.json().get("type").asString()).endsWith("/link-invalid");
        assertThat(visitor.post(
                                "/api/v1/auth/password-sets",
                                Map.of("token", newToken, "newPassword", "kiln-glaze-22xq"))
                        .status())
                .isEqualTo(204);
        assertThat(new ApiSession(client).login(email, "kiln-glaze-22xq").status())
                .isEqualTo(200);
    }
}
