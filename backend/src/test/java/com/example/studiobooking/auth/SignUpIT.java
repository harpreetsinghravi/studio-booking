package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-15 end to end on real HTTP and PostgreSQL. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class SignUpIT {

    private static final String SIGN_UP = "/api/v1/auth/sign-up";
    private static final String PASSWORD = "kiln-glaze-22xq";
    private static final String TAKEN = "An account with this email already exists. Sign in or reset your password.";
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

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(NINE);
    }

    @AfterEach
    void settle() {
        clock.reset();
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private static Map<String, Object> form(String email) {
        return new HashMap<>(Map.of("name", "Eve Novak", "email", email, "password", PASSWORD, "adultConfirmed", true));
    }

    private static Map<String, Object> with(String field, Object value) {
        var form = form("eve@example.com");
        form.put(field, value);
        return form;
    }

    private Map<String, Object> row(String email) {
        return tx.execute(status -> jdbc.sql("select * from accounts where email = :email")
                .param("email", email)
                .query()
                .singleRow());
    }

    private Map<String, String> fieldErrors(ApiSession.Answer answer) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(400);
        var errors = new HashMap<String, String>();
        answer.json()
                .get("errors")
                .forEach(error -> errors.put(
                        error.get("field").asString(),
                        error.get("code").asString() + ": "
                                + error.get("message").asString()));
        return errors;
    }

    @Test
    @DisplayName("AC-15.1 sign-up stores an Unconfirmed customer, starts no session and emails a 24-hour link")
    void should_createAnUnconfirmedCustomer() {
        var session = visitor();

        var answer = session.post(SIGN_UP, form("Eve@Example.com"));

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        assertThat(answer.json().get("status").asString()).isEqualTo("UNCONFIRMED");
        assertThat(answer.headers().getFirst("Location")).isEqualTo("/api/v1/me/profile");
        assertThat(answer.headers().get("Set-Cookie")).isNullOrEmpty();
        assertThat(session.get("/api/v1/auth/me").status()).isEqualTo(401);
        var row = row("eve@example.com");
        assertThat(row)
                .containsEntry(
                        "id", java.util.UUID.fromString(answer.json().get("id").asString()))
                .containsEntry("role", "CUSTOMER")
                .containsEntry("status", "UNCONFIRMED")
                .containsEntry("name", "Eve Novak")
                .containsEntry("phone", null)
                .containsEntry("email_confirmed_at", null);
        assertThat(row.get("adult_confirmed_at")).isNotNull();
        assertThat(row.get("password_hash").toString()).startsWith("{").doesNotContain(PASSWORD);
        assertThat(outbox.rowsTo("eve@example.com")).singleElement().satisfies(mail -> {
            assertThat(mail.get("template")).isEqualTo("CONFIRM_EMAIL");
            assertThat(mail.get("payload").toString())
                    .contains("/confirm-email#token=")
                    .doesNotContain("Eve", PASSWORD);
        });
        var check = session.post("/api/v1/auth/link-checks", Map.of("token", outbox.latestToken("eve@example.com")));
        assertThat(check.json().get("purpose").asString()).isEqualTo("CONFIRM_EMAIL");
        assertThat(check.json().get("expiresAt").asString()).isEqualTo("2027-01-13T09:00:00Z");
    }

    @Test
    @DisplayName("AC-15.1 a phone number is kept when given, and a blank or null one is stored as none")
    void should_storeThePhone() {
        for (var entry :
                List.of(Map.entry("with@example.com", "(212) 555-0142"), Map.entry("blank@example.com", "       "))) {
            var form = form(entry.getKey());
            form.put("phone", entry.getValue());
            assertThat(visitor().post(SIGN_UP, form).status()).isEqualTo(201);
        }
        var none = form("none@example.com");
        none.put("phone", null);
        assertThat(visitor().post(SIGN_UP, none).status()).isEqualTo(201);

        assertThat(row("with@example.com")).containsEntry("phone", "(212) 555-0142");
        assertThat(row("blank@example.com")).containsEntry("phone", null);
        assertThat(row("none@example.com")).containsEntry("phone", null);
    }

    @Test
    @DisplayName("AC-15.2 without the 18+ confirmation no account is created")
    void should_requireAdultConfirmation() {
        var missing = form("eve@example.com");
        missing.remove("adultConfirmed");
        for (var form : List.of(with("adultConfirmed", false), with("adultConfirmed", null), missing)) {
            assertThat(fieldErrors(visitor().post(SIGN_UP, form)))
                    .containsExactly(
                            Map.entry("adultConfirmed", "adult-required: You must be 18 or older to book classes"));
        }
        assertThat(visitor().post(SIGN_UP, with("adultConfirmed", "true")).status())
                .isEqualTo(400);
        assertThat(accounts.count()).isZero();
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-15.3 a bad email, a 14-character password and a bad phone are all reported at once")
    void should_reportEveryFieldAtOnce() {
        var form = form("eve@example");
        form.put("password", "q".repeat(14));
        form.put("phone", "abc");

        assertThat(fieldErrors(visitor().post(SIGN_UP, form)))
                .containsOnly(
                        Map.entry("email", "email: Enter an email address like name@example.com"),
                        Map.entry("password", "min-length: Use at least 15 characters"),
                        Map.entry("phone", "pattern: Enter a phone number, for example 555-0142"));
        assertThat(accounts.count()).isZero();
    }

    @Test
    @DisplayName("FR-10 FR-22 long, common and odd values answer 400 with the field, never 500, and store nothing")
    void should_refuseOddInput() {
        var cases = List.of(
                Map.entry("password", "password1234567"),
                Map.entry("password", "q".repeat(65)),
                Map.entry("password", "q".repeat(500_000)),
                Map.entry("email", "a".repeat(100_000) + "@example.com"),
                Map.entry("email", "a@" + "b.".repeat(50_000) + "com"),
                Map.entry("email", "eve@bücher.example"),
                Map.entry("email", "eve@example.com\r\nBcc: x@example.com"),
                Map.entry("name", " "),
                Map.entry("name", "\u200B\u200B"),
                Map.entry("name", "x".repeat(101)),
                Map.entry("name", "x".repeat(200_000)),
                Map.entry("name", "Eve\u0000Novak"),
                Map.entry("name", "Eve\r\nNovak"),
                Map.entry("name", "Eve \u202Egnp.exe"),
                Map.entry("phone", ""),
                Map.entry("phone", "5".repeat(100_000)),
                Map.entry("phone", "555-0142; drop"));
        for (var odd : cases) {
            var label = odd.getKey() + " of length " + odd.getValue().length();
            assertThat(fieldErrors(visitor().post(SIGN_UP, with(odd.getKey(), odd.getValue()))))
                    .as(label)
                    .containsKey(odd.getKey());
        }
        var session = visitor();
        var surrogate = session.exchange(
                "POST",
                SIGN_UP,
                "{\"name\":\"Eve \\uD800\",\"email\":\"eve@example.com\",\"password\":\"" + PASSWORD
                        + "\",\"adultConfirmed\":true}");
        assertThat(surrogate.status()).isEqualTo(400);
        assertThat(accounts.count()).isZero();
    }

    @Test
    @DisplayName("T-3 a request that names a role, status, id or other property is refused and creates nothing")
    void should_refuseMassAssignment() {
        for (var extra : List.of(
                Map.entry("role", (Object) "ADMIN"),
                Map.entry("status", (Object) "ACTIVE"),
                Map.entry("id", (Object) java.util.UUID.randomUUID().toString()),
                Map.entry("emailConfirmedAt", (Object) "2027-01-12T09:00:00Z"),
                Map.entry("sessionEpoch", (Object) 5))) {
            assertThat(visitor()
                            .post(SIGN_UP, with(extra.getKey(), extra.getValue()))
                            .status())
                    .as(extra.getKey())
                    .isEqualTo(400);
        }
        assertThat(accounts.count()).isZero();
    }

    @Test
    @DisplayName("AC-15.4 an address in use, in any letter case, by a customer or by staff, answers 409 and no email")
    void should_refuseADuplicate() {
        accounts.customer("ana@example.com", "Ana Ruiz", false);
        accounts.active("mira@example.com", "Mira Chen", Role.ADMIN);
        accounts.invited("jo@example.com", "Jo Park", Role.TEACHER);

        for (var email : List.of("Ana@Example.com", "MIRA@example.com", "jo@EXAMPLE.com")) {
            var answer = visitor().post(SIGN_UP, form(email));
            assertThat(answer.status()).as(email).isEqualTo(409);
            assertThat(answer.json().get("type").asString()).endsWith("/email-in-use");
            assertThat(answer.json().get("detail").asString()).isEqualTo(TAKEN);
            assertThat(answer.body()).doesNotContain("Ana Ruiz", "Mira Chen", "Jo Park", "ADMIN", "TEACHER");
        }

        assertThat(accounts.count()).isEqualTo(3);
        assertThat(outbox.count()).isZero();
        assertThat(row("mira@example.com")).containsEntry("role", "ADMIN").containsEntry("name", "Mira Chen");
    }

    @Test
    @DisplayName("AC-15.4 eight sign-ups for one address at once: one account, one email, the rest 409 (x3)")
    void should_createOneAccountWhenSignUpsRace() throws Exception {
        for (int round = 0; round < 3; round++) {
            var email = TestAccounts.uniqueEmail("race" + round);
            var go = new CountDownLatch(1);
            var results = new ArrayList<Future<ApiSession.Answer>>();
            var answers = new ArrayList<ApiSession.Answer>();
            try (var pool = Executors.newFixedThreadPool(8)) {
                for (int i = 0; i < 8; i++) {
                    var session = visitor();
                    var address = i % 2 == 0 ? email : email.toUpperCase(Locale.ROOT);
                    results.add(pool.submit(() -> {
                        go.await();
                        return session.post(SIGN_UP, form(address));
                    }));
                }
                go.countDown();
                for (var result : results) {
                    answers.add(result.get());
                }
            }

            assertThat(answers)
                    .extracting(ApiSession.Answer::status)
                    .containsExactlyInAnyOrder(201, 409, 409, 409, 409, 409, 409, 409);
            assertThat(answers.stream().filter(answer -> answer.status() == 409))
                    .allSatisfy(answer ->
                            assertThat(answer.json().get("detail").asString()).isEqualTo(TAKEN));
            assertThat(accounts.countByEmail(email)).isEqualTo(1);
            assertThat(outbox.rowsTo(email)).hasSize(1);
        }
    }

    @Test
    @DisplayName("K2 a sign-up that waits too long for the address answers 503 busy and stores nothing")
    void should_answerBusy() throws Exception {
        var inserted = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                accounts.customer("eve@example.com", "Someone", false);
                inserted.countDown();
                await(release);
                status.setRollbackOnly();
            }));
            assertThat(inserted.await(10, TimeUnit.SECONDS)).isTrue();

            var answer = visitor().post(SIGN_UP, form("eve@example.com"));

            release.countDown();
            holder.get();
            assertThat(answer.status()).as(answer.body()).isEqualTo(503);
            assertThat(answer.json().get("type").asString()).endsWith("/busy");
            assertThat(answer.headers().getFirst("Retry-After")).isEqualTo("2");
        }
        assertThat(accounts.count()).isZero();
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("T-2 sign-up without a CSRF token is refused")
    void should_requireCsrf() {
        var answer = new ApiSession(client).post(SIGN_UP, form("eve@example.com"));

        assertThat(answer.status()).isEqualTo(403);
        assertThat(answer.json().get("type").asString()).endsWith("/csrf-token");
        assertThat(accounts.count()).isZero();
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
