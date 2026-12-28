package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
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

@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class MyProfileIT {

    private static final String PROFILE = "/api/v1/me/profile";
    /** "Zoë" with the accent as a character of its own, and composed. */
    private static final String SPLIT = "Zoe\u0308 Ortiz";

    private static final String COMPOSED = "Zo\u00eb Ortiz";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private UUID ana;
    private String anaEmail;
    private ApiSession session;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        tx.executeWithoutResult(status -> classes.clear());
        accounts.reset();
        clock.set(TestClasses.studioTime("2027-01-04T10:00").toInstant());
        anaEmail = "ana@example.com";
        ana = accounts.customer(anaEmail, "Ana Ruiz", true);
        session = signIn(anaEmail);
    }

    private ApiSession signIn(String email) {
        var signedIn = new ApiSession(client);
        assertThat(signedIn.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return signedIn;
    }

    private ApiSession.Answer save(ApiSession who, String name, String phone, String etag) {
        var body = new HashMap<String, String>();
        body.put("name", name);
        body.put("phone", phone);
        return who.exchange("PUT", PROFILE, body, etag == null ? Map.of() : Map.of("If-Match", etag));
    }

    private String etag() {
        return session.get(PROFILE).headers().getFirst("ETag");
    }

    private String stored() {
        return tx.execute(status -> jdbc.sql(
                        "select name || '|' || coalesce(phone, '-') || '|' || version from accounts where id = ?")
                .param(ana)
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("AC-25.1 her new phone shows on her account and on the roster of her class")
    void should_correctDetails() {
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 4);
        tx.executeWithoutResult(status -> classes.booking(pots, ana));
        var before = session.get(PROFILE);
        assertThat(before.status()).isEqualTo(200);
        assertThat(before.json().propertyNames())
                .containsExactlyInAnyOrder(
                        "id", "name", "email", "phone", "status", "pendingEmail", "createdAt", "version");
        assertThat(before.headers().getFirst("ETag")).isEqualTo("\"0\"");

        var saved = save(session, "  Ana R. Ruiz ", "555-0142", "\"0\"");

        assertThat(saved.status()).as(saved.body()).isEqualTo(200);
        assertThat(saved.headers().getFirst("ETag")).isEqualTo("\"1\"");
        assertThat(saved.json().get("name").asString()).isEqualTo("Ana R. Ruiz");
        assertThat(saved.json().get("version").asInt()).isEqualTo(1);
        var roster = signIn("mira@example.com").get("/api/v1/staff/classes/" + pots + "/roster");
        assertThat(roster.json()
                        .get("bookings")
                        .get(0)
                        .get("customer")
                        .get("phone")
                        .asString())
                .isEqualTo("555-0142");
        // Saving the same again changes nothing; no phone removes it.
        assertThat(save(session, "Ana R. Ruiz", "555-0142", "\"1\"").headers().getFirst("ETag"))
                .isEqualTo("\"1\"");
        assertThat(save(session, "Ana R. Ruiz", null, "\"1\"")
                        .json()
                        .get("phone")
                        .isNull())
                .isTrue();
        assertThat(stored()).isEqualTo("Ana R. Ruiz|-|2");
    }

    @Test
    @DisplayName("AC-25.2 the rules of sign-up: each refusal names its field and nothing is saved")
    void should_validate() {
        var etag = etag();
        var cases = Map.of(
                new String[] {"", null}, "name|Enter your name",
                new String[] {"   ", null}, "name|Enter your name",
                new String[] {"\u200b", null}, "name|Enter your name",
                new String[] {"a".repeat(101), null}, "name|Name must be 100 characters or fewer",
                new String[] {"Ana\u202eRuiz", null}, "name|Name can’t contain control characters",
                new String[] {"Ana", "12345"}, "phone|Enter a phone number, for example 555-0142",
                new String[] {"Ana", ""}, "phone|Enter a phone number, for example 555-0142");

        cases.forEach((input, expected) -> {
            var answer = save(session, input[0], input[1], etag);

            assertThat(answer.status()).as(expected).isEqualTo(400);
            assertThat(answer.json()
                            .get("errors")
                            .valueStream()
                            .map(error -> error.get("field").asString() + "|"
                                    + error.get("message").asString()))
                    .contains(expected);
        });
        assertThat(session.exchange(
                                "PUT",
                                PROFILE,
                                Map.of("name", "Ana", "email", "eve@example.com"),
                                Map.of("If-Match", etag))
                        .status())
                .isEqualTo(400);
        assertThat(stored()).isEqualTo("Ana Ruiz|-|0");
    }

    @Test
    @DisplayName("Without If-Match 428, with an old or unreadable one 412, and nothing changes")
    void should_needTheCurrentVersion() {
        assertThat(save(session, "Ana B", null, null).status()).isEqualTo(428);
        assertThat(save(session, "Ana B", null, "\"0\"").status()).isEqualTo(200);
        var stale = save(session, "Ana C", null, "\"0\"");

        assertThat(stale.status()).isEqualTo(412);
        assertThat(stale.json().get("type").asString()).endsWith("/stale-version");
        assertThat(save(session, "Ana C", null, "1").status()).isEqualTo(412);
        assertThat(stored()).isEqualTo("Ana B|-|1");
    }

    @Test
    @DisplayName("AC-25.3 Ben can't change Ana's details, whatever account his page names; staff are refused")
    void should_onlyEverChangeTheSessionsAccount() {
        accounts.customer("ben@example.com", "Ben Okafor", true);
        var ben = signIn("ben@example.com");

        var answer = save(ben.namingAccount(ana), "Mallory", null, "\"0\"");

        assertThat(answer.status()).isEqualTo(409);
        assertThat(answer.json().get("type").asString()).endsWith("/different-account");
        accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var mira = signIn("mira@example.com");
        assertThat(mira.get(PROFILE).status()).isEqualTo(403);
        assertThat(save(mira, "Mallory", null, "\"0\"").status()).isEqualTo(403);
        assertThat(stored()).isEqualTo("Ana Ruiz|-|0");
    }

    @Test
    @DisplayName("K2 an account row held by somebody else: 503 busy with Retry-After, nothing saved")
    void should_answerBusy() throws Exception {
        var etag = etag();
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from accounts where id = ? for update")
                        .param(ana)
                        .query(UUID.class)
                        .single();
                held.countDown();
                try {
                    release.await(30, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();

            var answer = save(session, "Ana B", null, etag);
            release.countDown();
            holder.get();

            assertThat(answer.status()).as(answer.body()).isEqualTo(503);
            assertThat(answer.headers().getFirst("Retry-After")).isEqualTo("2");
        }
        assertThat(stored()).isEqualTo("Ana Ruiz|-|0");
    }

    @Test
    @DisplayName("Two saves of one version at once: one is stored, the other is 412")
    void should_storeOneOfTwoSaves() throws Exception {
        var etag = etag();
        var other = signIn(anaEmail);
        var locks = new LockWaits(jdbc, tx);

        var answers = locks.behindRowOf(
                anaEmail,
                java.util.List.<java.util.function.Supplier<ApiSession.Answer>>of(
                        () -> save(session, "Ana B", null, etag), () -> save(other, "Ana C", null, etag)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(200, 412);
        assertThat(stored()).isEqualTo("Ana B|-|1");
    }

    @Test
    @DisplayName("Names are stored composed, entered at profile change, sign-up and invitation; old rows stay")
    void should_composeNames() {
        var old = accounts.customer("old@example.com", SPLIT, true);
        assertThat(save(session, SPLIT, null, etag()).json().get("name").asString())
                .isEqualTo(COMPOSED);
        var visitor = new ApiSession(client).fetchCsrf();
        assertThat(visitor.post(
                                "/api/v1/auth/sign-up",
                                Map.of("name", SPLIT, "email", "new@example.com", "adultConfirmed", true))
                        .status())
                .isEqualTo(201);
        accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        var admin = signIn("olu@example.com");
        assertThat(admin.post(
                                "/api/v1/admin/staff-accounts",
                                Map.of("name", SPLIT, "email", "staff@example.com", "role", "TEACHER"))
                        .status())
                .isEqualTo(201);

        for (var email : new String[] {anaEmail, "new@example.com", "staff@example.com"}) {
            assertThat(nameOf(email)).as(email).isEqualTo(COMPOSED);
        }
        assertThat(nameOf("old@example.com")).isEqualTo(SPLIT);
        assertThat(old).isNotNull();
    }

    private String nameOf(String email) {
        return tx.execute(status -> jdbc.sql("select name from accounts where email = ?")
                .param(email)
                .query(String.class)
                .single());
    }
}
