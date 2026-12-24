package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

import com.example.studiobooking.accounts.PasswordSetByLink;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-06 end to end on real HTTP and PostgreSQL. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class PasswordResetIT {

    private static final String RESETS = "/api/v1/auth/password-resets";
    private static final String SETS = "/api/v1/auth/password-sets";
    private static final String CHECKS = "/api/v1/auth/link-checks";
    private static final String NEW_PASSWORD = "kiln-glaze-22xq";
    private static final String SLOW_GUESS = "slow wrong guess, long enough";
    private static final Instant NINE = Instant.parse("2027-01-12T09:00:00Z");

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
    PasswordResetRequests requests;

    @Autowired
    ApplicationEventPublisher events;

    @MockitoSpyBean
    AccountAuthenticationProvider provider;

    @BeforeEach
    void setUp() {
        accounts.reset();
        // Limits are per address and every test uses its own, so the clock may start at the same time each time.
        clock.set(NINE);
    }

    @AfterEach
    void settle() throws Exception {
        idle();
        clock.reset();
    }

    private void idle() throws Exception {
        requests.whenIdle().get(10, TimeUnit.SECONDS);
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private String activeAccount(String prefix) {
        var email = TestAccounts.uniqueEmail(prefix);
        accounts.active(email, "Ana Ruiz", Role.TEACHER);
        return email;
    }

    private String requestLink(String email) throws Exception {
        assertThat(visitor().post(RESETS, Map.of("email", email)).status()).isEqualTo(202);
        idle();
        return outbox.latestToken(email);
    }

    private String stateOf(String token) {
        return visitor()
                .post(CHECKS, Map.of("token", token))
                .json()
                .get("state")
                .asString();
    }

    private ApiSession.Answer set(String token, String password) {
        return visitor().post(SETS, Map.of("token", token, "newPassword", password));
    }

    private long resetMails(String email) {
        return outbox.rowsTo(email).stream()
                .filter(row -> "RESET_PASSWORD".equals(row.get("template")))
                .count();
    }

    private long openResetLinks() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from account_tokens
                        where purpose = 'RESET_PASSWORD' and consumed_at is null and superseded_at is null""").query(Long.class).single());
    }

    @Test
    @DisplayName("AC-06.1 an Active account is emailed a single-use reset link that is valid for 60 minutes")
    void should_emailAResetLink() throws Exception {
        var email = activeAccount("ana");

        var answer = visitor().post(RESETS, Map.of("email", email.toUpperCase(java.util.Locale.ROOT)));
        idle();

        assertThat(answer.status()).isEqualTo(202);
        assertThat(answer.body()).isEmpty();
        assertThat(resetMails(email)).isEqualTo(1);
        var check = visitor()
                .post(CHECKS, Map.of("token", outbox.latestToken(email)))
                .json();
        assertThat(check.get("state").asString()).isEqualTo("VALID");
        assertThat(check.get("purpose").asString()).isEqualTo("RESET_PASSWORD");
        assertThat(check.get("expiresAt").asString()).isEqualTo("2027-01-12T10:00:00Z");
    }

    @Test
    @DisplayName("AC-06.2 AC-16.6 every address gets the same answer; unknown, Invited and Deactivated get no email")
    void should_answerTheSameForEveryAddress() throws Exception {
        var invited = TestAccounts.uniqueEmail("invited");
        accounts.invited(invited, "Jo Park", Role.TEACHER);
        var deactivated = TestAccounts.uniqueEmail("gone");
        var goneId = accounts.active(deactivated, "Sam Cole", Role.TEACHER);
        accounts.setStatus(goneId, com.example.studiobooking.accounts.AccountStatus.DEACTIVATED);
        var unconfirmed = TestAccounts.uniqueEmail("unconfirmed");
        accounts.customer(unconfirmed, "Uma Lee", false);
        var active = activeAccount("active");
        var session = visitor();
        var expected = shape(session.post(RESETS, Map.of("email", TestAccounts.uniqueEmail("zed"))));

        for (var email : List.of(invited, deactivated, unconfirmed, active)) {
            assertThat(shape(session.post(RESETS, Map.of("email", email)))).isEqualTo(expected);
        }
        idle();

        assertThat(expected).startsWith("202 ");
        assertThat(outbox.count())
                .as("only the Active account and the unfinished sign-up were emailed")
                .isEqualTo(2);
        assertThat(outbox.rowsTo(unconfirmed)).hasSize(1);
        assertThat(resetMails(active)).isEqualTo(1);
    }

    /** Status, header names and values (except the per-request ones) and body. */
    private static String shape(ApiSession.Answer answer) {
        var headers = new TreeMap<String, String>(String.CASE_INSENSITIVE_ORDER);
        answer.headers().forEach((name, values) -> headers.put(name, values.toString()));
        headers.remove("Date");
        headers.remove("Connection"); // "close" on the 100th request of a connection, whatever was asked
        headers.remove("X-Correlation-Id");
        return answer.status() + " " + headers + " " + answer.body();
    }

    @Test
    @DisplayName("AC-06.2 the answer never waits for the account: it arrives while the account row is locked")
    void should_answerBeforeLookingAtTheAccount() throws Exception {
        var email = activeAccount("locked");
        var session = visitor();
        var locked = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from accounts where email = :email for update")
                        .param("email", email)
                        .query(UUID.class)
                        .single();
                locked.countDown();
                await(release);
            }));
            assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

            var answer = session.post(RESETS, Map.of("email", email));

            assertThat(answer.status()).isEqualTo(202);
            assertThat(outbox.count()).isZero();
            release.countDown();
            holder.get();
        }
        idle();
        assertThat(resetMails(email)).isEqualTo(1);
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    @DisplayName("AC-06.3 at 59 minutes the new password works and the other signed-in device is signed out")
    void should_resetAndEndOtherSessions() throws Exception {
        var email = activeAccount("ana");
        var other = new ApiSession(client);
        assertThat(other.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        var token = requestLink(email);
        clock.set(NINE.plus(Duration.ofMinutes(59)));
        assertThat(other.get("/api/v1/auth/me").status()).isEqualTo(200);

        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        var after = other.get("/api/v1/auth/me");
        assertThat(after.status()).isEqualTo(401);
        assertThat(after.json().get("type").asString()).endsWith("/session-ended");
        assertThat(new ApiSession(client).login(email, TestAccounts.PASSWORD).status())
                .isEqualTo(401);
        assertThat(new ApiSession(client).login(email, NEW_PASSWORD).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-06.3 the link still works one second before the 60th minute")
    void should_workUntilTheSixtiethMinute() throws Exception {
        var email = activeAccount("edge");
        var token = requestLink(email);

        clock.set(NINE.plus(Duration.ofMinutes(60)).minusSeconds(1));

        assertThat(stateOf(token)).isEqualTo("VALID");
        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-06.4 from the 60th minute, and at 61 minutes, the link has expired and a new one can be asked for")
    void should_expire() throws Exception {
        var email = activeAccount("ana");
        var token = requestLink(email);

        for (var age : List.of(Duration.ofMinutes(60), Duration.ofSeconds(3601), Duration.ofMinutes(61))) {
            clock.set(NINE.plus(age));
            assertThat(stateOf(token)).isEqualTo("EXPIRED");
            var refused = set(token, NEW_PASSWORD);
            assertThat(refused.status()).isEqualTo(422);
            assertThat(refused.json().get("type").asString()).endsWith("/link-expired");
        }
        assertThat(stateOf(requestLink(email))).isEqualTo("VALID");
    }

    @Test
    @DisplayName("AC-06.5 a used link says it no longer works")
    void should_refuseAUsedLink() throws Exception {
        var email = activeAccount("ana");
        var token = requestLink(email);
        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(stateOf(token)).isEqualTo("USED");
        var again = set(token, "slip-cast-77-bowls");
        assertThat(again.status()).isEqualTo(422);
        assertThat(again.json().get("type").asString()).endsWith("/link-used");
        assertThat(again.headers().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
    }

    @Test
    @DisplayName("AC-06.6 a 14-character password is refused with 'Use at least 15 characters' and the link stays")
    void should_refuseAShortPassword() throws Exception {
        var email = activeAccount("ana");
        var token = requestLink(email);

        var refused = set(token, "q".repeat(14));

        assertThat(refused.status()).isEqualTo(400);
        var error = refused.json().get("errors").get(0);
        assertThat(error.get("field").asString()).isEqualTo("newPassword");
        assertThat(error.get("message").asString()).isEqualTo("Use at least 15 characters");
        assertThat(stateOf(token)).isEqualTo("VALID");
    }

    @Test
    @DisplayName("FR-22 a reset accepts a long non-ASCII passphrase over 72 bytes, and it signs in")
    void should_acceptALongNonAsciiPassword() throws Exception {
        var email = activeAccount("ana");
        var token = requestLink(email);
        var password = "\u0433".repeat(40);

        assertThat(set(token, password).status()).isEqualTo(204);
        assertThat(new ApiSession(client).login(email, password).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-21 two requests using one reset link at the same moment: exactly one 204, one 422 link-used")
    void should_letOneRequestUseTheLink() throws Exception {
        for (int round = 0; round < 5; round++) {
            var email = activeAccount("race" + round);
            var token = requestLink(email);

            var answers = together(2, i -> {
                var session = visitor();
                return () -> session.post(SETS, Map.of("token", token, "newPassword", "kiln-glaze-race-" + i + "-x"));
            });

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactlyInAnyOrder(204, 422);
            assertThat(tx.<Integer>execute(status -> jdbc.sql("select session_epoch from accounts where email = :email")
                            .param("email", email)
                            .query(Integer.class)
                            .single()))
                    .isEqualTo(1);
        }
    }

    @Test
    @DisplayName("NFR-12 the 6th request within an hour answers 202 and sends nothing; an hour later one is sent again")
    void should_limitRequestsPerAddress() throws Exception {
        var email = activeAccount("busy");
        var session = visitor();
        for (int i = 0; i < 6; i++) {
            assertThat(session.post(RESETS, Map.of("email", email)).status()).isEqualTo(202);
        }
        idle();
        assertThat(resetMails(email)).isEqualTo(5);
        assertThat(openResetLinks()).as("each new link replaced the one before").isEqualTo(1);

        clock.set(NINE.plus(Duration.ofHours(1)));
        session.post(RESETS, Map.of("email", email));
        idle();
        assertThat(resetMails(email)).isEqualTo(6);
    }

    @Test
    @DisplayName("NFR-12 twenty requests at the same moment send five emails and leave one usable link")
    void should_holdTheLimitForParallelRequests() throws Exception {
        var email = activeAccount("parallel");

        var answers = together(20, i -> {
            var session = visitor();
            return () -> session.post(RESETS, Map.of("email", email));
        });
        idle();

        assertThat(answers).extracting(ApiSession.Answer::status).containsOnly(202);
        assertThat(resetMails(email)).isEqualTo(5);
        assertThat(openResetLinks()).isEqualTo(1);
    }

    private ApiSession.Answer signIn(String email, String password) {
        return new ApiSession(client).login(email, password);
    }

    private void lockOut(String email) {
        for (int i = 0; i < 5; i++) {
            assertThat(signIn(email, "wrong password, long enough").status()).isEqualTo(401);
        }
        assertLocked(email);
    }

    private void assertLocked(String email) {
        assertThat(signIn(email, TestAccounts.PASSWORD).status()).isEqualTo(423);
    }

    @Test
    @DisplayName("FR-17 a completed reset ends the lock at once, whatever case the address was typed in")
    void should_liftTheLockWhenThePasswordIsReset() throws Exception {
        var email = activeAccount("locked-out");
        var other = activeAccount("other");
        lockOut(email.toUpperCase(java.util.Locale.ROOT));
        lockOut(other);

        var token = requestLink(email);
        assertThat(signIn(email, TestAccounts.PASSWORD).status())
                .as("asking for a link lifts nothing")
                .isEqualTo(423);
        assertThat(set(token, "q".repeat(14)).status()).isEqualTo(400);
        assertThat(signIn(email, TestAccounts.PASSWORD).status())
                .as("a refused password lifts nothing")
                .isEqualTo(423);
        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(signIn(email, NEW_PASSWORD).status()).isEqualTo(200);
        assertLocked(other);
    }

    @Test
    @DisplayName("FR-17 a used link lifts nothing")
    void should_keepTheLockWhenTheLinkIsRefused() throws Exception {
        var email = activeAccount("used");
        var token = requestLink(email);
        assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);
        lockOut(email);

        assertThat(set(token, "slip-cast-77-bowls").status()).isEqualTo(422);

        assertLocked(email);
    }

    @Test
    @DisplayName("FR-17 five new failures after a reset lock the address again")
    void should_lockAgainAfterAReset() throws Exception {
        var email = activeAccount("again");
        lockOut(email);
        assertThat(set(requestLink(email), NEW_PASSWORD).status()).isEqualTo(204);

        lockOut(email);
    }

    @Test
    @DisplayName("FR-17 FR-75 a staff set-password link lifts the lock too")
    void should_liftTheLockThroughAStaffLink() {
        var admin = activeAccount("admin");
        jdbcRole(admin, Role.ADMIN);
        var olu = new ApiSession(client);
        assertThat(olu.login(admin, TestAccounts.PASSWORD).status()).isEqualTo(200);
        var invited = TestAccounts.uniqueEmail("invited");
        lockOut(invited);
        assertThat(olu.post(
                                "/api/v1/admin/staff-accounts",
                                Map.of("name", "Jo Park", "email", invited, "role", "TEACHER"))
                        .status())
                .isEqualTo(201);
        assertThat(signIn(invited, NEW_PASSWORD).status()).isEqualTo(423);

        assertThat(set(outbox.latestToken(invited), NEW_PASSWORD).status()).isEqualTo(204);

        assertThat(signIn(invited, NEW_PASSWORD).status()).isEqualTo(200);
    }

    private void jdbcRole(String email, Role role) {
        tx.executeWithoutResult(status -> jdbc.sql("update accounts set role = :role where email = :email")
                .param("role", role.name())
                .param("email", email)
                .update());
    }

    @Test
    @DisplayName("FR-17 a wrong password still being checked when the password is set doesn't count afterwards")
    void should_notCountACheckThatStartedBeforeTheReset() throws Exception {
        var email = activeAccount("inflight");
        for (int i = 0; i < 4; i++) {
            assertThat(signIn(email, "wrong password, long enough").status()).isEqualTo(401);
        }
        var token = requestLink(email);
        var checking = new CountDownLatch(1);
        var finish = new CountDownLatch(1);
        doAnswer(call -> {
                    Authentication attempt = call.getArgument(0);
                    if (SLOW_GUESS.equals(attempt.getCredentials())) {
                        checking.countDown();
                        await(finish);
                    }
                    return call.callRealMethod();
                })
                .when(provider)
                .authenticate(any());
        try (var pool = Executors.newSingleThreadExecutor()) {
            var guess = pool.submit(() -> signIn(email, SLOW_GUESS));
            assertThat(checking.await(10, TimeUnit.SECONDS)).isTrue();

            assertThat(set(token, NEW_PASSWORD).status()).isEqualTo(204);
            finish.countDown();

            assertThat(guess.get(10, TimeUnit.SECONDS).status()).isEqualTo(401);
        }
        for (int i = 0; i < 4; i++) {
            assertThat(signIn(email, "wrong password, long enough").status()).isEqualTo(401);
        }
        assertThat(signIn(email, NEW_PASSWORD).status())
                .as("four failures since the reset: the earlier guess is not the fifth")
                .isEqualTo(200);
    }

    @Test
    @DisplayName("FR-17 NFR-16 the lock ends only when the change commits, and the event prints no address")
    void should_keepTheLockWhenTheChangeRollsBack() {
        var email = activeAccount("rolled-back");
        lockOut(email);
        var event = new PasswordSetByLink(
                UUID.randomUUID(), email, com.example.studiobooking.accounts.LinkPurpose.RESET_PASSWORD);

        tx.executeWithoutResult(status -> {
            events.publishEvent(event);
            status.setRollbackOnly();
        });
        assertLocked(email);
        tx.executeWithoutResult(status -> events.publishEvent(event));

        assertThat(signIn(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        assertThat(event.toString()).doesNotContain("@");
    }

    private static List<ApiSession.Answer> together(
            int count, java.util.function.IntFunction<java.util.concurrent.Callable<ApiSession.Answer>> prepare)
            throws Exception {
        var go = new CountDownLatch(1);
        var results = new ArrayList<Future<ApiSession.Answer>>();
        try (var pool = Executors.newFixedThreadPool(count)) {
            for (int i = 0; i < count; i++) {
                var call = prepare.apply(i);
                results.add(pool.submit(() -> {
                    go.await();
                    return call.call();
                }));
            }
            go.countDown();
            var answers = new ArrayList<ApiSession.Answer>();
            for (var result : results) {
                answers.add(result.get());
            }
            return answers;
        }
    }
}
