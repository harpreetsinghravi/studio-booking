package com.example.studiobooking.database;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-14: every change to an account or its links says who made it and when. The signed-in account is the actor;
 * start-up and link holders with no session are the system (the nil UUID).
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class AuditTrailIT {

    private static final UUID SYSTEM = new UUID(0, 0);
    private static final Instant T0 = Instant.parse("2027-01-12T09:00:00Z");
    private static final Instant T1 = T0.plus(Duration.ofHours(1));

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    StaffAccountStore store;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(T0);
    }

    @AfterEach
    void resetClock() {
        clock.reset();
    }

    private record Stamp(UUID createdBy, Instant createdAt, UUID updatedBy, Instant updatedAt) {}

    private List<Stamp> stamps(String from) {
        return tx.execute(status -> jdbc.sql(
                        "select created_by, created_at, updated_by, updated_at from " + from + " order by 2")
                .query((rs, n) -> new Stamp(
                        rs.getObject("created_by", UUID.class),
                        rs.getObject("created_at", OffsetDateTime.class).toInstant(),
                        rs.getObject("updated_by", UUID.class),
                        rs.getObject("updated_at", OffsetDateTime.class).toInstant()))
                .list());
    }

    @Test
    @DisplayName("NFR-14 an invitation records the admin, then setting the password records the link holder")
    void should_recordActorAndTime() {
        var adminEmail = TestAccounts.uniqueEmail("olu");
        var adminId = accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        var email = TestAccounts.uniqueEmail("mira");
        admin.post("/api/v1/admin/staff-accounts", Map.of("name", "Mira Chen", "email", email, "role", "TEACHER"));
        var account = "accounts where email = '" + email + "'";
        var byAdmin = new Stamp(adminId, T0, adminId, T0);

        assertThat(stamps(account)).containsExactly(byAdmin);
        assertThat(stamps("account_tokens")).containsExactly(byAdmin);
        assertThat(stamps("email_outbox")).containsExactly(byAdmin);

        clock.set(T1);
        new ApiSession(client)
                .fetchCsrf()
                .post(
                        "/api/v1/auth/password-sets",
                        Map.of("token", outbox.latestToken(email), "newPassword", "kiln-glaze-22xq"));

        var byHolder = new Stamp(adminId, T0, SYSTEM, T1);
        assertThat(stamps(account)).containsExactly(byHolder);
        assertThat(stamps("account_tokens")).containsExactly(byHolder);
    }

    @Test
    @DisplayName("NFR-14 a link replaced by a newer one records when and by whom")
    void should_recordWhoSupersededALink() {
        store.inviteFirstAdmin("Studio owner", "owner@example.com");
        clock.set(T1);

        store.inviteFirstAdmin("Studio owner", "owner@example.com");

        assertThat(stamps("account_tokens"))
                .containsExactly(new Stamp(SYSTEM, T0, SYSTEM, T1), new Stamp(SYSTEM, T1, SYSTEM, T1));
    }

    @Test
    @DisplayName("NFR-14 a role change and a deactivation record the admin and the time, the ended link too")
    void should_recordStaffChanges() {
        var adminEmail = TestAccounts.uniqueEmail("olu");
        var adminId = accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        var created = admin.post(
                "/api/v1/admin/staff-accounts",
                Map.of("name", "Mira Chen", "email", TestAccounts.uniqueEmail("mira"), "role", "TEACHER"));
        var id = created.json().get("id").asString();
        var account = "accounts where id = '" + id + "'";
        // Joined (only an Active account's role can change), without touching the audit columns or the open link.
        tx.executeWithoutResult(status -> jdbc.sql(
                        "update accounts set status = 'ACTIVE', password_hash = '{noop}x' where id = cast(:id as uuid)")
                .param("id", id)
                .update());

        clock.set(T1);
        admin.exchange(
                "PUT",
                "/api/v1/admin/staff-accounts/" + id + "/role",
                Map.of("role", "ADMIN"),
                Map.of("If-Match", "\"0\""));
        assertThat(stamps(account)).containsExactly(new Stamp(adminId, T0, adminId, T1));

        var later = T1.plus(Duration.ofMinutes(1));
        clock.set(later);
        admin.exchange("POST", "/api/v1/admin/staff-accounts/" + id + "/deactivate", null);
        assertThat(stamps(account)).containsExactly(new Stamp(adminId, T0, adminId, later));
        assertThat(stamps("account_tokens")).containsExactly(new Stamp(adminId, T0, adminId, later));
    }
}
