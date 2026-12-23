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
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-04 and US-05 end to end on real HTTP and PostgreSQL. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class StaffLifecycleIT {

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
    @DisplayName("AC-04.2 a deactivated account holds no email or password, keeps its name, and its sessions end")
    void should_eraseAndEndSessions() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = signedIn(email);

        var answer = deactivate(olu, id);

        assertThat(answer.status()).isEqualTo(200);
        var json = answer.json();
        assertThat(json.get("status").asString()).isEqualTo("DEACTIVATED");
        assertThat(json.get("email").isNull()).isTrue();
        assertThat(json.get("name").asString()).isEqualTo("Mira Chen");
        assertThat(json.get("deactivatedAt").asString()).isNotBlank();
        var row = tx.execute(status -> jdbc.sql("select email, password_hash, name from accounts where id = :id")
                .param("id", id)
                .query()
                .singleRow());
        assertThat(row.get("email")).isNull();
        assertThat(row.get("password_hash")).isNull();
        assertThat(row.get("name")).isEqualTo("Mira Chen");
        assertThat(olu.get(BASE + "/" + id).body()).doesNotContain(email);

        var next = mira.get("/api/v1/auth/me");
        assertThat(next.status()).isEqualTo(401);
        assertThat(next.json().get("type").asString()).endsWith("/session-ended");
        assertThat(new ApiSession(client).login(email, TestAccounts.PASSWORD).status())
                .isEqualTo(401);

        var again = deactivate(olu, id);
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.json()).isEqualTo(olu.get(BASE + "/" + id).json());
        assertThat(again.json().get("version").asLong())
                .isEqualTo(json.get("version").asLong());
    }

    @Test
    @DisplayName("FR-77 a reset link sent before the deactivation no longer works")
    void should_endOpenResetLinks() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        new ApiSession(client).fetchCsrf().post("/api/v1/auth/password-resets", Map.of("email", email));
        org.awaitility.Awaitility.await().until(() -> outbox.rowsTo(email).size() == 1);
        var token = outbox.latestToken(email);

        assertThat(deactivate(olu, id).status()).isEqualTo(200);

        var visitor = new ApiSession(client).fetchCsrf();
        var answer =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "kiln-glaze-22xq"));
        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-invalid");
        var check = visitor.post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(check.json().get("state").asString()).isEqualTo("INVALID");
        assertThat(openLinks(id)).isZero();
    }

    @Test
    @DisplayName("FR-77 a used link of a deactivated account is INVALID too, not 'used'")
    void should_answerInvalidForAUsedLinkOfADeactivatedAccount() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("jo");
        var created = olu.post(BASE, Map.of("name", "Jo Park", "email", email, "role", "TEACHER"));
        var token = outbox.latestToken(email);
        var visitor = new ApiSession(client).fetchCsrf();
        var set = Map.of("token", token, "newPassword", "kiln-glaze-22xq");
        assertThat(visitor.post("/api/v1/auth/password-sets", set).status()).isEqualTo(204);
        var used = visitor.post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(used.json().get("state").asString()).isEqualTo("USED");

        deactivate(olu, UUID.fromString(created.json().get("id").asString()));

        var check = visitor.post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(check.json().get("state").asString()).isEqualTo("INVALID");
        assertThat(visitor.post("/api/v1/auth/password-sets", set)
                        .json()
                        .get("type")
                        .asString())
                .endsWith("/link-invalid");
    }

    @Test
    @DisplayName("FR-77 emails still waiting for a deactivated address are removed, sent ones and others are kept")
    void should_dropUnsentEmails() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("jo");
        var other = TestAccounts.uniqueEmail("kim");
        var created = olu.post(BASE, Map.of("name", "Jo Park", "email", email, "role", "TEACHER"));
        olu.post(BASE, Map.of("name", "Kim Ode", "email", other, "role", "TEACHER"));
        tx.executeWithoutResult(status -> jdbc.sql("""
                        insert into email_outbox
                            (id, template, recipient_email, payload, status, next_attempt_at, finished_at, sent_at)
                        values (uuidv7(), 'SET_PASSWORD', :email, '{}', 'SENT', now(), now(), now())""").param("email", email).update());

        deactivate(olu, UUID.fromString(created.json().get("id").asString()));

        assertThat(outbox.rowsTo(email)).extracting(row -> row.get("status")).containsExactly("SENT");
        assertThat(outbox.rowsTo(other)).hasSize(1);
    }

    @Test
    @DisplayName("FR-79 the role of an Invited or Deactivated account can't be changed")
    void should_refuseARoleChangeUnlessActive() {
        var olu = admin();
        var invited = accounts.invited(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var gone = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        assertThat(deactivate(olu, gone).status()).isEqualTo(200);

        for (var id : java.util.List.of(invited, gone)) {
            var current = olu.get(BASE + "/" + id);

            var answer = changeRole(olu, id, "ADMIN", current.headers().getFirst("ETag"));

            assertThat(answer.status()).isEqualTo(422);
            assertThat(answer.json().get("type").asString()).endsWith("/role-change-not-allowed");
            assertThat(olu.get(BASE + "/" + id).json()).isEqualTo(current.json());
        }
    }

    @Test
    @DisplayName("FR-77 a double-clicked deactivation answers 200 twice with the same account")
    void should_answerBothOfTwoDeactivationsAtOnce() throws Exception {
        var olu = admin();
        var id = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        var go = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<ApiSession.Answer> click = () -> {
                go.await();
                return deactivate(olu, id);
            };
            var first = pool.submit(click);
            var second = pool.submit(click);
            go.countDown();

            assertThat(first.get().status()).isEqualTo(200);
            assertThat(second.get().status()).isEqualTo(200);
            assertThat(second.get().json()).isEqualTo(first.get().json());
        }
    }

    private long openLinks(UUID accountId) {
        return tx.execute(
                status -> jdbc.sql("""
                        select count(*) from account_tokens
                        where account_id = :id and consumed_at is null and superseded_at is null""").param("id", accountId).query(Long.class).single());
    }

    @Test
    @DisplayName("AC-04.4 the only Active admin can't deactivate himself and is told why")
    void should_refuseTheOnlyAdmin() {
        var email = TestAccounts.uniqueEmail("olu");
        var id = accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        var olu = signedIn(email);

        var answer = deactivate(olu, id);

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/self-deactivation");
        assertThat(answer.json().get("detail").asString())
                .isEqualTo("You can't deactivate yourself while you're the only admin.");
        assertThat(accounts.statusOf(id)).isEqualTo("ACTIVE");
        assertThat(olu.get(BASE).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-04.5 a teacher is refused when she tries to deactivate the admin")
    void should_refuseATeacher() {
        var oluId = accounts.active(TestAccounts.uniqueEmail("olu"), "Olu Adeyemi", Role.ADMIN);
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);

        var answer = deactivate(signedIn(email), oluId);

        assertThat(answer.status()).isEqualTo(403);
        assertThat(accounts.statusOf(oluId)).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("AC-05.1 a new role applies on the member's next request, both ways")
    void should_applyARoleOnTheNextRequest() {
        var olu = admin();
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = signedIn(email);
        assertThat(mira.get(BASE).status()).isEqualTo(403);
        var before = olu.get(BASE + "/" + id).headers().getFirst("ETag");

        var promoted = changeRole(olu, id, "ADMIN", before);

        assertThat(promoted.status()).isEqualTo(200);
        assertThat(promoted.json().get("role").asString()).isEqualTo("ADMIN");
        assertThat(promoted.headers().getFirst("ETag")).isNotEqualTo(before);
        assertThat(mira.get(BASE).status()).isEqualTo(200);
        assertThat(mira.get("/api/v1/auth/me").json().get("role").asString()).isEqualTo("ADMIN");

        assertThat(changeRole(olu, id, "TEACHER", promoted.headers().getFirst("ETag"))
                        .status())
                .isEqualTo(200);
        assertThat(mira.get(BASE).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("AC-05.2 the only admin can't make himself a teacher")
    void should_refuseToLeaveNoAdmin() {
        var email = TestAccounts.uniqueEmail("olu");
        var id = accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        accounts.invited(TestAccounts.uniqueEmail("second"), "Jo Park", Role.ADMIN);
        var olu = signedIn(email);

        var answer = changeRole(olu, id, "TEACHER", "\"0\"");

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/last-admin");
        assertThat(olu.get(BASE).status()).as("still an admin").isEqualTo(200);
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "1"})
    @DisplayName("FR-79 a role is a name, never its position in the list")
    void should_refuseARoleByNumber(String position) {
        var olu = admin();
        var id = accounts.invited(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);

        for (Object role : java.util.List.of(position, Integer.valueOf(position))) {
            var answer =
                    olu.exchange("PUT", BASE + "/" + id + "/role", Map.of("role", role), Map.of("If-Match", "\"0\""));

            assertThat(answer.status()).as("role %s", role).isEqualTo(400);
        }
        assertThat(olu.get(BASE + "/" + id).json().get("role").asString()).isEqualTo("TEACHER");
    }

    @Test
    @DisplayName("AC-05.3 a teacher can't change her own role")
    void should_refuseOwnRoleChangeByATeacher() {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = signedIn(email);

        assertThat(changeRole(mira, id, "ADMIN", "\"0\"").status()).isEqualTo(403);
        assertThat(mira.get("/api/v1/auth/me").json().get("role").asString()).isEqualTo("TEACHER");
    }

    @Test
    @DisplayName("FR-79 a role change needs the current ETag, and only reaches staff accounts")
    void should_useOptimisticLocking() {
        var olu = admin();
        var id = accounts.invited(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var customer = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);

        assertThat(changeRole(olu, id, "ADMIN", null).status()).isEqualTo(428);
        var stale = changeRole(olu, id, "ADMIN", "\"7\"");
        assertThat(stale.status()).isEqualTo(412);
        assertThat(stale.json().get("type").asString()).endsWith("/stale-version");
        var same = changeRole(olu, id, "TEACHER", "\"0\"");
        assertThat(same.status()).isEqualTo(200);
        assertThat(same.headers().getFirst("ETag")).isEqualTo("\"0\"");
        assertThat(changeRole(olu, customer, "ADMIN", "\"0\"").status()).isEqualTo(404);
        assertThat(deactivate(olu, customer).status()).isEqualTo(404);
        assertThat(deactivate(olu, UUID.randomUUID()).status()).isEqualTo(404);
        assertThat(accounts.statusOf(customer)).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("FR-77 a reset and a deactivation at the same moment always end deactivated, with no password")
    void should_neverSurviveARace() throws Exception {
        var olu = admin();
        for (int round = 0; round < 5; round++) {
            var email = TestAccounts.uniqueEmail("race" + round);
            var id = accounts.active(email, "Mira Chen", Role.TEACHER);
            new ApiSession(client).fetchCsrf().post("/api/v1/auth/password-resets", Map.of("email", email));
            org.awaitility.Awaitility.await().until(() -> outbox.rowsTo(email).size() == 1);
            var token = outbox.latestToken(email);
            var visitor = new ApiSession(client).fetchCsrf();
            var go = new java.util.concurrent.CountDownLatch(1);
            try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
                var reset = pool.submit(() -> {
                    go.await();
                    return visitor.post(
                            "/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "kiln-glaze-22xq"));
                });
                var gone = pool.submit(() -> {
                    go.await();
                    return deactivate(olu, id);
                });
                go.countDown();
                assertThat(gone.get().status()).isEqualTo(200);
                assertThat(reset.get().status()).isIn(204, 422);
            }
            assertThat(accounts.statusOf(id)).isEqualTo("DEACTIVATED");
            var erased = tx.execute(
                    status -> jdbc.sql("select count(*) from accounts where id = :id and password_hash is null")
                            .param("id", id)
                            .query(Long.class)
                            .single());
            assertThat(erased).as("password_hash is null").isEqualTo(1);
        }
    }
}
