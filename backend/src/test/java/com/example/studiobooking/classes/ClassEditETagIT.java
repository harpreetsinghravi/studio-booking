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
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Edits and deletions that meet (ADR-001): a test transaction holds a row until the requests are queued on it, so
 * the order in which they arrived decides and every race has one known outcome.
 */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ClassEditETagIT {

    private static final String BASE = "/api/v1/staff/classes/";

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

    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final CountDownLatch release = new CountDownLatch(1);

    private UUID mira;
    private UUID ben;
    private UUID pots;
    private ApiSession admin;
    private ApiSession teacher;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(TestClasses.studioTime("2027-01-04T10:00").toInstant());
        accounts.active("owner@example.com", "Olu Adeyemi", Role.ADMIN);
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ben = accounts.active("ben@example.com", "Ben Okafor", Role.TEACHER);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 8);
        admin = signedIn("owner@example.com");
        teacher = signedIn("mira@example.com");
    }

    @AfterEach
    void tearDown() {
        release.countDown();
        executor.close();
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession.Answer edit(ApiSession session, String title, UUID teacherId) {
        return session.exchange(
                "PUT",
                BASE + pots,
                Map.of(
                        "title",
                        title,
                        "description",
                        "A fixture class for tests.",
                        "startLocal",
                        "2027-01-16T10:00",
                        "durationMinutes",
                        120,
                        "teacherId",
                        teacherId.toString(),
                        "capacity",
                        8),
                Map.of("If-Match", "\"0\""));
    }

    private ApiSession.Answer delete() {
        return admin.exchange("DELETE", BASE + pots, null);
    }

    private ApiSession.Answer deactivate(UUID id) {
        return admin.post("/api/v1/admin/staff-accounts/" + id + "/deactivate", Map.of());
    }

    /**
     * Holds the row selected by {@code lock} in a transaction of its own until {@link #release}, then runs
     * {@code then} and commits.
     */
    private CompletableFuture<Void> hold(String lock, UUID id, Runnable then) {
        var held = new CountDownLatch(1);
        var holder = CompletableFuture.runAsync(
                () -> tx.executeWithoutResult(status -> {
                    jdbc.sql(lock).param("id", id).query(UUID.class).single();
                    held.countDown();
                    await(release);
                    then.run();
                }),
                executor);
        await(held);
        return holder;
    }

    private CompletableFuture<Void> holdClass(Runnable then) {
        return hold("select id from classes where id = :id for update", pots, then);
    }

    private CompletableFuture<Void> holdAccount(UUID id) {
        return hold("select id from accounts where id = :id for no key update", id, () -> {});
    }

    private static void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(20, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private CompletableFuture<ApiSession.Answer> queuedAs(int position, Supplier<ApiSession.Answer> request) {
        var answer = CompletableFuture.supplyAsync(request, executor);
        Awaitility.await()
                .atMost(Duration.ofMillis(2500))
                .pollInterval(Duration.ofMillis(10))
                .until(() ->
                        tx.execute(status -> jdbc.sql("""
                                select count(*) from pg_stat_activity
                                where datname = current_database() and wait_event_type = 'Lock'""").query(Long.class).single()) >= position);
        return answer;
    }

    private List<ApiSession.Answer> inOrder(
            CompletableFuture<Void> holder, Supplier<ApiSession.Answer> first, Supplier<ApiSession.Answer> second)
            throws Exception {
        var one = queuedAs(1, first);
        var two = queuedAs(2, second);
        release.countDown();
        holder.get(10, TimeUnit.SECONDS);
        return List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS));
    }

    private List<String> titles() {
        return tx.execute(status ->
                jdbc.sql("select title from classes").query(String.class).list());
    }

    private long orphans() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from classes c join accounts a on a.id = c.teacher_id
                        where a.status <> 'ACTIVE'""").query(Long.class).single());
    }

    @Test
    @DisplayName("AC-12.2 two edits of the same version: the first is stored, the second is told it is stale")
    void should_refuseTheSecondEdit() throws Exception {
        var answers = inOrder(
                holdClass(() -> {}), () -> edit(teacher, "Mira's title", mira), () -> edit(admin, "Olu's title", mira));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertThat(answers.get(1).status()).as(answers.get(1).body()).isEqualTo(412);
        assertThat(answers.get(1).json().get("type").asString()).endsWith("/stale-version");
        assertThat(titles()).containsExactly("Mira's title");
    }

    @RepeatedTest(10)
    @DisplayName("AC-12.2 unordered simultaneous edits: exactly one 200 and one 412")
    void should_storeExactlyOne() throws Exception {
        var start = new CountDownLatch(1);
        var one = CompletableFuture.supplyAsync(
                () -> {
                    await(start);
                    return edit(teacher, "Mira's title", mira);
                },
                executor);
        var two = CompletableFuture.supplyAsync(
                () -> {
                    await(start);
                    return edit(admin, "Olu's title", mira);
                },
                executor);
        start.countDown();

        assertThat(List.of(
                        one.get(10, TimeUnit.SECONDS).status(),
                        two.get(10, TimeUnit.SECONDS).status()))
                .containsExactlyInAnyOrder(200, 412);
    }

    @Test
    @DisplayName("AC-14.1 an edit queued behind a deletion finds no class")
    void should_refuseTheEditOfADeletedClass() throws Exception {
        var answers = inOrder(holdClass(() -> {}), this::delete, () -> edit(teacher, "Too late", mira));

        assertThat(answers.get(0).status()).isEqualTo(204);
        assertThat(answers.get(1).status()).isEqualTo(404);
        assertThat(titles()).isEmpty();
    }

    @Test
    @DisplayName("AC-14.1 a deletion queued behind an edit still deletes")
    void should_deleteAfterTheEdit() throws Exception {
        var answers = inOrder(holdClass(() -> {}), () -> edit(teacher, "Renamed", mira), this::delete);

        assertThat(answers.get(0).status()).isEqualTo(200);
        assertThat(answers.get(1).status()).isEqualTo(204);
        assertThat(titles()).isEmpty();
    }

    @Test
    @DisplayName("AC-14.1 a deletion that waited for the first booking sees the history and is refused")
    void should_seeHistoryAfterTheLock() throws Exception {
        var holder = holdClass(() -> classes.history(pots));
        var answer = queuedAs(1, this::delete);
        release.countDown();
        holder.get(10, TimeUnit.SECONDS);

        assertThat(answer.get(10, TimeUnit.SECONDS).status()).isEqualTo(422);
        assertThat(titles()).containsExactly("Pinch pots");
    }

    @Test
    @DisplayName("AC-12.3 an edit that waited for a booking sees it and can't move the class")
    void should_seeTheSeatsAfterTheLock() throws Exception {
        var holder = holdClass(() -> classes.seats(pots, 8, 0));
        var answer = queuedAs(
                1,
                () -> teacher.exchange(
                        "PUT",
                        BASE + pots,
                        Map.of(
                                "title",
                                "Pinch pots",
                                "description",
                                "A fixture class for tests.",
                                "startLocal",
                                "2027-01-16T11:00",
                                "durationMinutes",
                                120,
                                "teacherId",
                                mira.toString(),
                                "capacity",
                                8),
                        Map.of("If-Match", "\"0\"")));
        release.countDown();
        holder.get(10, TimeUnit.SECONDS);

        assertThat(answer.get(10, TimeUnit.SECONDS).body()).contains("time-locked");
    }

    @Test
    @DisplayName("AC-04.3 a deactivation queued behind a reassignment sees the class and is refused")
    void should_refuseTheDeactivationAfterAReassignment() throws Exception {
        var answers = inOrder(holdAccount(ben), () -> edit(teacher, "Ben's now", ben), () -> deactivate(ben));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertThat(answers.get(1).status()).isEqualTo(422);
        assertThat(answers.get(1).json().get("type").asString()).endsWith("/teaches-upcoming-classes");
        assertThat(orphans()).isZero();
    }

    @Test
    @DisplayName("AC-12.2 a teacher deactivated while the class is reassigned to them is refused")
    void should_refuseAGoneTeacher() throws Exception {
        var answers = inOrder(holdAccount(ben), () -> deactivate(ben), () -> edit(teacher, "Ben's now", ben));

        assertThat(answers.get(0).status()).isEqualTo(200);
        assertThat(answers.get(1).status()).isEqualTo(400);
        assertThat(answers.get(1).body()).contains("teacher-not-active");
        assertThat(titles()).containsExactly("Pinch pots");
        assertThat(orphans()).isZero();
    }

    @Test
    @DisplayName("AC-14.3 a caller deactivated while the deletion waits deletes nothing")
    void should_refuseAFormerStaffMember() throws Exception {
        var answers = inOrder(holdAccount(mira), () -> deactivateTeacherOfNothing(), () -> teacherDelete());

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertThat(answers.get(1).status()).isEqualTo(403);
        assertThat(titles()).containsExactly("Pinch pots");
    }

    /** Mira gives her class away first, so she can be deactivated. */
    private ApiSession.Answer deactivateTeacherOfNothing() {
        tx.executeWithoutResult(status -> jdbc.sql("update classes set teacher_id = :ben")
                .param("ben", ben)
                .update());
        return deactivate(mira);
    }

    private ApiSession.Answer teacherDelete() {
        return teacher.exchange("DELETE", BASE + pots, null);
    }

    @Test
    @DisplayName("NFR-01 a class held for one lock wait: the edit is run again and stored")
    void should_retryAfterALockTimeout(CapturedOutput output) throws Exception {
        var holder = holdClass(() -> {});
        var answer = CompletableFuture.supplyAsync(() -> edit(teacher, "Second time lucky", mira), executor);
        Awaitility.await()
                .atMost(Duration.ofSeconds(8))
                .until(() -> output.getAll().contains("running the command again (attempt 2 of 3)"));
        release.countDown();
        holder.get(10, TimeUnit.SECONDS);

        assertThat(answer.get(10, TimeUnit.SECONDS).status()).isEqualTo(200);
        assertThat(titles()).containsExactly("Second time lucky");
    }

    @Test
    @DisplayName("NFR-01 a class held throughout: edit and deletion answer 503 busy and change nothing")
    void should_answerBusy() throws Exception {
        var holder = holdClass(() -> {});

        var edit = CompletableFuture.supplyAsync(() -> edit(teacher, "Never stored", mira), executor);
        var delete = CompletableFuture.supplyAsync(this::delete, executor);

        for (var answer : List.of(edit.get(20, TimeUnit.SECONDS), delete.get(20, TimeUnit.SECONDS))) {
            assertThat(answer.status()).as(answer.body()).isEqualTo(503);
            assertThat(answer.json().get("type").asString()).endsWith("/busy");
            assertThat(answer.headers().getFirst("Retry-After")).isEqualTo("2");
        }
        assertThat(holder.isDone()).as("the row is still held").isFalse();
        release.countDown();
        holder.get(10, TimeUnit.SECONDS);
        assertThat(titles()).containsExactly("Pinch pots");
    }
}
