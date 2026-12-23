package com.example.studiobooking.classes;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * OI-B8, FR-78: creating a class and deactivating its teacher at the same moment never leaves an upcoming class
 * with a deactivated teacher. A test transaction holds the teacher's row until both requests are queued on a lock,
 * so both passed every earlier check and the order in which they arrived decides.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class TeacherAssignmentConcurrencyIT {

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private UUID mira;
    private UUID ben;
    private ApiSession admin;
    private ApiSession teacher;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
        clock.set(TestClasses.studioTime("2027-01-04T10:00").toInstant());
        accounts.active("owner@example.com", "Olu Adeyemi", Role.ADMIN);
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ben = accounts.active("ben@example.com", "Ben Okafor", Role.TEACHER);
        admin = signedIn("owner@example.com");
        teacher = signedIn("ben@example.com");
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession.Answer create(ApiSession session) {
        return session.post(
                "/api/v1/staff/classes",
                Map.of(
                        "title",
                        "Pinch pots",
                        "description",
                        "Make small bowls by hand.",
                        "startLocal",
                        "2027-01-16T10:00",
                        "durationMinutes",
                        120,
                        "teacherId",
                        mira.toString(),
                        "capacity",
                        6));
    }

    private ApiSession.Answer deactivate(UUID id) {
        return admin.post("/api/v1/admin/staff-accounts/" + id + "/deactivate", Map.of());
    }

    private long orphans() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from classes c join accounts a on a.id = c.teacher_id
                        where a.status <> 'ACTIVE'""").query(Long.class).single());
    }

    /** Holds the account's row until released. */
    private void hold(UUID row, CountDownLatch held, CountDownLatch release) {
        // "no key update" lets a foreign-key check through: only a request that locks the row itself waits.
        tx.executeWithoutResult(status -> {
            jdbc.sql("select id from accounts where id = :id for no key update")
                    .param("id", row)
                    .query(UUID.class)
                    .single();
            held.countDown();
            await(release);
        });
    }

    /** Runs the requests in this order while the teacher's row is held, then lets them go. */
    private List<ApiSession.Answer> queued(
            UUID heldRow,
            ExecutorService executor,
            Supplier<ApiSession.Answer> first,
            Supplier<ApiSession.Answer> second)
            throws Exception {
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var holder = executor.submit(() -> hold(heldRow, held, release));
        try {
            await(held);
            var one = CompletableFuture.supplyAsync(first, executor);
            awaitWaiting(1);
            var two = CompletableFuture.supplyAsync(second, executor);
            awaitWaiting(2);
            release.countDown();
            holder.get(10, TimeUnit.SECONDS);
            return List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS));
        } finally {
            release.countDown();
        }
    }

    private void awaitWaiting(int requests) throws InterruptedException {
        var deadline = System.nanoTime() + Duration.ofSeconds(2).toNanos();
        while (tx.execute(status -> jdbc.sql("""
                                select count(*) from pg_stat_activity
                                where datname = current_database() and wait_event_type = 'Lock'""").query(Long.class).single()) < requests) {
            assertThat(System.nanoTime())
                    .as("request %s waits for a row lock", requests)
                    .isLessThan(deadline);
            Thread.onSpinWait();
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(10, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    @ParameterizedTest
    @CsvSource({"true", "false"})
    @DisplayName("AC-04.3 a deactivation queued behind a class creation sees the class")
    void should_refuseTheDeactivation(boolean createdByTheSameAdmin) throws Exception {
        var creator = createdByTheSameAdmin ? admin : teacher;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var answers = queued(mira, executor, () -> create(creator), () -> deactivate(mira));

            assertThat(answers.get(0).status()).isEqualTo(201);
            assertThat(answers.get(1).status()).isEqualTo(422);
            assertThat(answers.get(1).json().get("type").asString()).endsWith("/teaches-upcoming-classes");
        }
        assertThat(orphans()).isZero();
        assertThat(accounts.statusOf(mira)).isEqualTo("ACTIVE");
    }

    @ParameterizedTest
    @CsvSource({"true", "false"})
    @DisplayName("AC-08.5 a class creation queued behind a deactivation is refused")
    void should_refuseTheClass(boolean createdByTheSameAdmin) throws Exception {
        var creator = createdByTheSameAdmin ? admin : teacher;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var answers = queued(mira, executor, () -> deactivate(mira), () -> create(creator));

            assertThat(answers.get(0).status()).isEqualTo(200);
            assertThat(answers.get(1).status()).isEqualTo(400);
            assertThat(answers.get(1).body()).contains("teacher-not-active");
        }
        assertThat(tx.<Long>execute(status -> classes.count())).isZero();
    }

    @ParameterizedTest
    @CsvSource({"true"})
    @DisplayName("AC-08.6 a creator deactivated while the request waits creates nothing")
    void should_refuseAFormerStaffMember(boolean once) throws Exception {
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var answers = queued(ben, executor, () -> deactivate(ben), () -> create(teacher));

            assertThat(answers.get(0).status()).isEqualTo(200);
            assertThat(answers.get(1).status()).isEqualTo(403);
        }
        assertThat(tx.<Long>execute(status -> classes.count())).isZero();
    }

    @Test
    @DisplayName("AC-08.2 a creation that waited past its start is judged on the time it got the lock (ADR-001)")
    void should_readTheTimeAfterTheLock() throws Exception {
        clock.set(TestClasses.studioTime("2027-01-16T09:59").toInstant());
        var creator = signedIn("ben@example.com");
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var holder = executor.submit(() -> hold(mira, held, release));
            try {
                await(held);
                var answer = CompletableFuture.supplyAsync(() -> create(creator), executor);
                awaitWaiting(1);
                clock.set(TestClasses.studioTime("2027-01-16T10:00").toInstant().plusSeconds(1));
                release.countDown();
                holder.get(10, TimeUnit.SECONDS);

                var refused = answer.get(10, TimeUnit.SECONDS);
                assertThat(refused.status()).isEqualTo(400);
                assertThat(refused.body()).contains("start-in-past");
            } finally {
                release.countDown();
            }
        }
        assertThat(tx.<Long>execute(status -> classes.count())).isZero();
    }

    @RepeatedTest(15)
    @DisplayName("AC-04.3 unordered simultaneous requests: one wins, no deadlock, no orphaned class")
    void should_neverOrphanAClass() throws Exception {
        var start = new CountDownLatch(1);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var created = CompletableFuture.supplyAsync(
                    () -> {
                        await(start);
                        return create(admin);
                    },
                    executor);
            var removed = CompletableFuture.supplyAsync(
                    () -> {
                        await(start);
                        return deactivate(mira);
                    },
                    executor);
            start.countDown();

            var outcome = List.of(
                    created.get(10, TimeUnit.SECONDS).status(),
                    removed.get(10, TimeUnit.SECONDS).status());
            assertThat(outcome).isIn(List.of(201, 422), List.of(400, 200));
        }
        assertThat(orphans()).isZero();
    }
}
