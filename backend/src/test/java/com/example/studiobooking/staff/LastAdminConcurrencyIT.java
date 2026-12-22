package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * RULE-20: two Active admins acting on each other, or on themselves, at the same moment leave exactly one. The one
 * who loses a race against the other has lost the role (403); of two who demote themselves, the second is the only
 * admin (422). A test
 * transaction holds the admin rows until both requests are waiting for them, so both passed every earlier check.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class LastAdminConcurrencyIT {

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

    @ParameterizedTest
    @CsvSource({
        "demote,demote,other,403,/forbidden",
        "deactivate,deactivate,other,403,/forbidden",
        "demote,deactivate,other,403,/forbidden",
        "demote,demote,self,422,/last-admin"
    })
    @DisplayName("FR-80 of two simultaneous changes exactly one succeeds and one Active admin remains")
    void should_keepOneAdmin(String first, String second, String target, int refusedStatus, String refusedType)
            throws Exception {
        var emails = List.of(TestAccounts.uniqueEmail("olu"), TestAccounts.uniqueEmail("kim"));
        var ids = List.of(
                accounts.active(emails.get(0), "Olu Adeyemi", Role.ADMIN),
                accounts.active(emails.get(1), "Kim Ode", Role.ADMIN));
        var sessions = List.of(signedIn(emails.get(0)), signedIn(emails.get(1)));
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        List<Integer> statuses;
        String refusal;

        try (var pool = Executors.newFixedThreadPool(3)) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from accounts where role = 'ADMIN' and status = 'ACTIVE' for update")
                        .query(UUID.class)
                        .list();
                held.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();
            var a = pool.submit(() -> act(first, sessions.get(0), ids.get("self".equals(target) ? 0 : 1)));
            var b = pool.submit(() -> act(second, sessions.get(1), ids.get("self".equals(target) ? 1 : 0)));
            org.awaitility.Awaitility.await()
                    .atMost(Duration.ofMillis(2500))
                    .pollInterval(Duration.ofMillis(20))
                    .until(() -> waitingForALock() == 2);
            release.countDown();
            holder.get();
            var answers = List.of(a.get(), b.get());
            statuses = answers.stream().map(ApiSession.Answer::status).toList();
            refusal = answers.stream()
                    .filter(answer -> answer.status() != 200)
                    .findFirst()
                    .orElseThrow()
                    .json()
                    .get("type")
                    .asString();
        }

        assertThat(statuses).containsExactlyInAnyOrder(200, refusedStatus);
        assertThat(refusal).endsWith(refusedType);
        assertThat(activeAdmins()).isEqualTo(1);
    }

    private static ApiSession.Answer act(String action, ApiSession session, UUID target) {
        return "demote".equals(action) ? changeRole(session, target, "TEACHER", "\"0\"") : deactivate(session, target);
    }

    private long waitingForALock() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from pg_stat_activity
                        where datname = current_database() and wait_event_type = 'Lock'""").query(Long.class).single());
    }

    private long activeAdmins() {
        return tx.execute(status -> jdbc.sql("select count(*) from accounts where role = 'ADMIN' and status = 'ACTIVE'")
                .query(Long.class)
                .single());
    }
}
