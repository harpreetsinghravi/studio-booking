package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Account row locks: how long anything waits for one, the one order they are taken in, and what a request sees once
 * it gets its lock. A test transaction plays the other party, so each interleaving happens every time.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class AccountLockingIT {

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

    @Autowired
    StaffAccountStore store;

    private ExecutorService pool;
    private final CountDownLatch release = new CountDownLatch(1);

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
        pool = Executors.newFixedThreadPool(2);
    }

    @AfterEach
    void tearDown() {
        release.countDown();
        pool.close();
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private void sql(String statement, UUID id) {
        jdbc.sql(statement).param("id", id).update();
    }

    private void lockRow(UUID id) {
        jdbc.sql("select id from accounts where id = :id for update")
                .param("id", id)
                .query(UUID.class)
                .single();
    }

    /**
     * Runs {@code first} in a transaction of its own, keeps it open until {@code release}, then runs {@code then} and
     * commits. Returns once {@code first} has run.
     */
    private Future<?> holding(Runnable first, Runnable then) throws InterruptedException {
        var held = new CountDownLatch(1);
        var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
            first.run();
            held.countDown();
            try {
                release.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            then.run();
        }));
        assertThat(held.await(5, TimeUnit.SECONDS)).isTrue();
        return holder;
    }

    /** Until the other request waits for a lock, or has finished without needing one. */
    private void awaitBlockedOrDone(Future<?> request) {
        Awaitility.await()
                .atMost(Duration.ofMillis(2500))
                .pollInterval(Duration.ofMillis(20))
                .until(() -> request.isDone()
                        || tx.execute(status -> jdbc.sql("""
                                select count(*) from pg_stat_activity
                                where datname = current_database() and wait_event_type = 'Lock'""").query(Long.class).single()) > 0);
    }

    @Test
    @DisplayName("FR-20 a stuck account row costs one reset request 3 s, not the queue, and none of the hourly five")
    void should_keepSendingResetsPastAStuckRow() throws Exception {
        var stuck = TestAccounts.uniqueEmail("stuck");
        var free = TestAccounts.uniqueEmail("free");
        var id = accounts.active(stuck, "Mira Chen", Role.TEACHER);
        accounts.active(free, "Jo Park", Role.TEACHER);
        var visitor = new ApiSession(client).fetchCsrf();
        var holder = holding(() -> lockRow(id), () -> {});

        visitor.post("/api/v1/auth/password-resets", Map.of("email", stuck));
        visitor.post("/api/v1/auth/password-resets", Map.of("email", free));

        Awaitility.await()
                .atMost(Duration.ofSeconds(8))
                .until(() -> outbox.rowsTo(free).size() == 1);
        assertThat(holder.isDone()).as("the row is still held").isFalse();
        assertThat(outbox.rowsTo(stuck)).isEmpty();
        release.countDown();
        holder.get();

        for (int i = 0; i < 6; i++) {
            visitor.post("/api/v1/auth/password-resets", Map.of("email", stuck));
        }
        // The worker takes requests in turn: once a later one is done, so are all six.
        visitor.post("/api/v1/auth/password-resets", Map.of("email", free));
        Awaitility.await().until(() -> outbox.rowsTo(free).size() == 2);
        assertThat(outbox.rowsTo(stuck)).hasSize(5);
    }

    @ParameterizedTest
    @ValueSource(strings = {"role", "deactivate"})
    @DisplayName("NFR-01 a role change or deactivation gives up on a held row after 3 s and changes nothing")
    void should_notWaitForeverForARow(String action) throws Exception {
        var adminEmail = TestAccounts.uniqueEmail("olu");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var id = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        var olu = signedIn(adminEmail);
        var holder = holding(() -> lockRow(id), () -> {});

        var request = pool.submit(() -> change(olu, action, id));

        assertBusy(request.get(8, TimeUnit.SECONDS));
        release.countDown();
        holder.get();
        assertThat(roleAndStatus(id)).isEqualTo("TEACHER:ACTIVE");
    }

    /** ADR-001 §3, contract response Busy. */
    private static void assertBusy(ApiSession.Answer answer) {
        assertThat(answer.status()).isEqualTo(503);
        assertThat(answer.json().get("type").asString()).endsWith("/busy");
        assertThat(answer.json().get("correlationId").asString()).isNotEmpty();
        assertThat(answer.headers().getFirst("Retry-After")).isEqualTo("2");
        assertThat(answer.body()).doesNotContain("Exception").doesNotContain("@");
    }

    @Test
    @DisplayName("NFR-01 an invitation gives up on the caller's held row: 503 busy and nobody is invited")
    void should_answerBusyToAnInvitation() throws Exception {
        var adminEmail = TestAccounts.uniqueEmail("olu");
        var adminId = accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var olu = signedIn(adminEmail);
        var invited = TestAccounts.uniqueEmail("jo");
        var holder = holding(() -> lockRow(adminId), () -> {});

        var request = pool.submit(() -> olu.post(BASE, Map.of("name", "Jo Park", "email", invited, "role", "ADMIN")));

        assertBusy(request.get(8, TimeUnit.SECONDS));
        release.countDown();
        holder.get();
        assertThat(accounts.countByEmail(invited)).isZero();
        assertThat(outbox.rowsTo(invited)).isEmpty();
    }

    @Test
    @DisplayName("NFR-01 creating a class gives up on the teacher's held row: 503 busy and no class")
    void should_answerBusyToANewClass() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = signedIn(email);
        var body = Map.of(
                "title",
                "Wheel throwing basics",
                "description",
                "Center, open and pull your first cylinder.",
                "startLocal",
                "2099-01-13T18:30",
                "durationMinutes",
                120,
                "teacherId",
                id.toString(),
                "capacity",
                8);
        var holder = holding(() -> lockRow(id), () -> {});

        var request = pool.submit(() -> mira.post("/api/v1/staff/classes", body));

        assertBusy(request.get(8, TimeUnit.SECONDS));
        release.countDown();
        holder.get();
        assertThat(jdbc.sql("select count(*) from classes where teacher_id = :id")
                        .param("id", id)
                        .query(Long.class)
                        .single())
                .isZero();
    }

    @Test
    @DisplayName("FR-75 set password gives up on a held row: 503 busy, and the link still works afterwards")
    void should_answerBusyToSetPassword() throws Exception {
        var email = TestAccounts.uniqueEmail("owner");
        store.inviteFirstAdmin("Studio owner", email);
        var id = jdbcId(email);
        var body = Map.of("token", outbox.latestToken(email), "newPassword", "kiln-glaze-22xq");
        var visitor = new ApiSession(client).fetchCsrf();
        var holder = holding(() -> lockRow(id), () -> {});

        var request = pool.submit(() -> visitor.post("/api/v1/auth/password-sets", body));

        assertBusy(request.get(8, TimeUnit.SECONDS));
        release.countDown();
        holder.get();
        assertThat(visitor.post("/api/v1/auth/password-sets", body).status()).isEqualTo(204);
    }

    /**
     * Only a sign-in with the right password writes to the row, so only it can meet the lock. A wrong password gets
     * the same 401 whether the address exists or not: 503 tells nobody which addresses are registered (FR-16).
     */
    @Test
    @DisplayName("FR-16 FR-17 a sign-in that ends in 503 counts as no failure and reveals no address")
    void should_answerBusyToSignInWithoutCountingIt() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var visitor = new ApiSession(client).fetchCsrf();
        for (int i = 0; i < 3; i++) {
            assertThat(visitor.login(email, "wrong password, long enough").status())
                    .isEqualTo(401);
        }
        var holder = holding(() -> lockRow(id), () -> {});

        var known = visitor.login(email, "wrong password, long enough");
        var unknown = visitor.login(TestAccounts.uniqueEmail("nobody"), "wrong password, long enough");

        assertThat(known.status()).isEqualTo(401);
        assertThat(unknown.status()).isEqualTo(401);
        assertThat(known.json().get("detail")).isEqualTo(unknown.json().get("detail"));
        assertThat(known.json().get("type")).isEqualTo(unknown.json().get("type"));
        var right = pool.submit(() -> visitor.login(email, TestAccounts.PASSWORD));
        assertBusy(right.get(8, TimeUnit.SECONDS));
        assertThat(visitor.cookie("SESSION")).isNull();
        release.countDown();
        holder.get();
        // Four failures so far: had the 503 counted as the fifth, this would answer 423.
        assertThat(visitor.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
    }

    private UUID jdbcId(String email) {
        return tx.execute(status -> jdbc.sql("select id from accounts where email = :email")
                .param("email", email)
                .query(UUID.class)
                .single());
    }

    private static ApiSession.Answer change(ApiSession session, String action, UUID target) {
        return "role".equals(action)
                ? session.exchange(
                        "PUT", BASE + "/" + target + "/role", Map.of("role", "ADMIN"), Map.of("If-Match", "\"0\""))
                : session.exchange("POST", BASE + "/" + target + "/deactivate", null);
    }

    private String roleAndStatus(UUID id) {
        return tx.execute(status -> jdbc.sql("select role || ':' || status from accounts where id = :id")
                .param("id", id)
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("RULE-20 the target is locked in id order with the admins, so no deadlock can form")
    void should_lockAccountsInIdOrder() throws Exception {
        var emails = List.of(TestAccounts.uniqueEmail("a"), TestAccounts.uniqueEmail("b"));
        var ids = List.of(
                accounts.active(emails.get(0), "Olu Adeyemi", Role.TEACHER),
                accounts.active(emails.get(1), "Kim Ode", Role.TEACHER));
        // PostgreSQL orders uuids by their bytes, which is the order of their text form.
        var sorted = ids.stream().sorted(Comparator.comparing(UUID::toString)).toList();
        var target = sorted.get(0);
        var caller = sorted.get(1);
        accounts.setRole(caller, Role.ADMIN);
        var olu = signedIn(emails.get(ids.indexOf(caller)));
        // Another transaction taking the same two rows in id order: the lower one now, the higher one later.
        var holder = holding(() -> lockRow(target), () -> lockRow(caller));

        var request = pool.submit(() -> change(olu, "role", target));
        awaitBlockedOrDone(request);
        release.countDown();

        holder.get(10, TimeUnit.SECONDS);
        assertThat(request.get(10, TimeUnit.SECONDS).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-73 the start-up invitation locks the account before its links")
    void should_lockBeforeTouchingLinksAtStartUp() throws Exception {
        var email = TestAccounts.uniqueEmail("owner");
        store.inviteFirstAdmin("Studio owner", email);
        var id = tx.execute(status -> jdbc.sql("select id from accounts where email = :email")
                .param("email", email)
                .query(UUID.class)
                .single());
        // Set password holds the account and then takes its link.
        var holder = holding(
                () -> lockRow(id),
                () -> jdbc.sql("select id from account_tokens where account_id = :id for update")
                        .param("id", id)
                        .query(UUID.class)
                        .list());

        var restart = pool.submit(() -> store.inviteFirstAdmin("Studio owner", email));
        awaitBlockedOrDone(restart);
        release.countDown();

        holder.get(10, TimeUnit.SECONDS);
        restart.get(10, TimeUnit.SECONDS);
        assertThat(outbox.rowsTo(email)).hasSize(2);
    }

    @ParameterizedTest
    @ValueSource(strings = {"demoted", "deactivated"})
    @DisplayName("FR-81 an invitation under way when its admin is demoted or deactivated is refused")
    void should_refuseAnInvitationFromAFormerAdmin(String change) throws Exception {
        var adminEmail = TestAccounts.uniqueEmail("kim");
        var adminId = accounts.active(adminEmail, "Kim Ode", Role.ADMIN);
        var kim = signedIn(adminEmail);
        var invited = TestAccounts.uniqueEmail("jo");
        var update = "demoted".equals(change) ? "update accounts set role = 'TEACHER' where id = :id" : """
                        update accounts set status = 'DEACTIVATED', email = null, password_hash = null,
                               deactivated_at = now() where id = :id""";
        var holder = holding(() -> sql(update, adminId), () -> {});

        var request = pool.submit(() -> kim.post(BASE, Map.of("name", "Jo Park", "email", invited, "role", "ADMIN")));
        awaitBlockedOrDone(request);
        release.countDown();
        holder.get();

        assertThat(request.get().status()).isEqualTo(403);
        assertThat(accounts.countByEmail(invited)).isZero();
        assertThat(outbox.rowsTo(invited)).isEmpty();
    }

    /**
     * Olu stays an Active admin, Kim is demoted while her request waits. With Olu as the target she used to be told
     * that he is the only admin.
     */
    @ParameterizedTest
    @CsvSource({"role,teacher", "deactivate,teacher", "role,onlyAdmin", "deactivate,onlyAdmin"})
    @DisplayName("FR-81 an admin demoted while their change waits for the lock gets 403 and changes nothing")
    void should_refuseAChangeFromAFormerAdmin(String action, String who) throws Exception {
        var onlyAdmin = accounts.active(TestAccounts.uniqueEmail("olu"), "Olu Adeyemi", Role.ADMIN);
        var demotedEmail = TestAccounts.uniqueEmail("kim");
        var demoted = accounts.active(demotedEmail, "Kim Ode", Role.ADMIN);
        var teacher = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        var target = "teacher".equals(who) ? teacher : onlyAdmin;
        var before = roleAndStatus(target);
        var kim = signedIn(demotedEmail);
        var holder = holding(() -> sql("update accounts set role = 'TEACHER' where id = :id", demoted), () -> {});
        var newRole = "teacher".equals(who) ? "ADMIN" : "TEACHER";

        var request = pool.submit(() -> "role".equals(action)
                ? kim.exchange(
                        "PUT", BASE + "/" + target + "/role", Map.of("role", newRole), Map.of("If-Match", "\"0\""))
                : change(kim, action, target));
        awaitBlockedOrDone(request);
        release.countDown();
        holder.get();

        assertThat(request.get().status()).isEqualTo(403);
        assertThat(roleAndStatus(target)).isEqualTo(before);
    }
}
