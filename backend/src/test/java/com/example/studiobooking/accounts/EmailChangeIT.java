package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-34: a change of address, through its emailed link. */
@HttpIntegrationTest
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.closure-log.dir=target/closure-log-email"})
class EmailChangeIT {

    private static final String REQUEST = "/api/v1/me/email-change";
    private static final String CONFIRM = "/api/v1/auth/email-confirmations";
    private static final String NEW_PASSWORD = "a wheel and two bags of clay";
    private static final Instant NINE = Instant.parse("2027-01-04T09:00:00Z");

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

    private String anaEmail;
    private String newEmail;
    private UUID ana;
    private ApiSession session;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(NINE);
        anaEmail = TestAccounts.uniqueEmail("ana");
        newEmail = TestAccounts.uniqueEmail("ana.ruiz");
        ana = accounts.customer(anaEmail, "Ana Ruiz", true);
        session = signIn(anaEmail, TestAccounts.PASSWORD);
    }

    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    private ApiSession signIn(String email, String password) {
        var signedIn = new ApiSession(client);
        var answer = signedIn.login(email, password);
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return signedIn;
    }

    private int signInStatus(String email) {
        return new ApiSession(client).login(email, TestAccounts.PASSWORD).status();
    }

    private ApiSession.Answer request(ApiSession by, String address) {
        return by.post(REQUEST, Map.of("newEmail", address));
    }

    private ApiSession.Answer confirm(String token) {
        return new ApiSession(client).fetchCsrf().post(CONFIRM, Map.of("token", token));
    }

    private String requested(String address) {
        assertThat(request(session, address).status()).isEqualTo(202);
        return outbox.latestToken(address);
    }

    private static void assertType(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    private String pending() {
        var value = session.get("/api/v1/me/profile").json().get("pendingEmail");
        return value == null || value.isNull() ? "none" : value.asString();
    }

    private String one(String sql, Object... params) {
        return tx.execute(status -> {
            var spec = jdbc.sql(sql);
            for (var param : params) {
                spec = spec.param(param);
            }
            return spec.query(String.class).single();
        });
    }

    private String addressOf(UUID account) {
        return one("select email from accounts where id = ?", account);
    }

    @Test
    @DisplayName(
            "AC-34.1 AC-34.2 the link goes to the new address; the old one stays until it is used, then the new one"
                    + " signs in; the session goes on")
    void should_changeThroughTheLink() {
        var answer = request(session, newEmail.toUpperCase(java.util.Locale.ROOT));

        assertThat(answer.status()).as(answer.body()).isEqualTo(202);
        assertThat(addressOf(ana)).isEqualTo(anaEmail);
        assertThat(pending()).isEqualTo(newEmail);
        assertThat(outbox.rowsTo(newEmail))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("payload").toString())
                        .contains("/confirm-email#token=", "changeOf")
                        .doesNotContain("Ana Ruiz", anaEmail));
        assertThat(outbox.rowsTo(anaEmail)).isEmpty();
        var token = outbox.latestToken(newEmail);
        var check = new ApiSession(client).fetchCsrf().post("/api/v1/auth/link-checks", Map.of("token", token));
        assertThat(check.json().get("state").asString()).isEqualTo("VALID");
        assertThat(check.json().get("purpose").asString()).isEqualTo("CHANGE_EMAIL");
        assertThat(check.body()).doesNotContain("@");
        // Looking changes nothing.
        assertThat(addressOf(ana)).isEqualTo(anaEmail);

        var confirmed = confirm(token);

        assertThat(confirmed.status()).as(confirmed.body()).isEqualTo(200);
        assertThat(confirmed.json().get("outcome").asString()).isEqualTo("CONFIRMED");
        assertThat(confirmed.json().get("purpose").asString()).isEqualTo("CHANGE_EMAIL");
        assertThat(addressOf(ana)).isEqualTo(newEmail);
        assertThat(session.get("/api/v1/auth/me").status()).isEqualTo(200);
        assertThat(pending()).isEqualTo("none");
        assertThat(signInStatus(newEmail)).isEqualTo(200);
        assertThat(signInStatus(anaEmail)).isEqualTo(401);
        assertType(confirm(token), 422, "link-used");
    }

    @Test
    @DisplayName("AC-34.2 the link works for 24 hours: one second before, not at the end")
    void should_expireAfter24Hours() {
        var token = requested(newEmail);

        clock.set(NINE.plus(Duration.ofHours(24)));
        assertType(confirm(token), 422, "link-expired");
        clock.set(NINE.plus(Duration.ofHours(24)).minusSeconds(1));
        assertThat(confirm(token).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("A newer request replaces the link before it")
    void should_supersedeTheEarlierLink() {
        var first = requested(newEmail);
        var other = TestAccounts.uniqueEmail("ana.other");
        var second = requested(other);

        assertType(confirm(first), 422, "link-superseded");
        assertThat(confirm(second).status()).isEqualTo(200);
        assertThat(addressOf(ana)).isEqualTo(other);
    }

    @Test
    @DisplayName("AC-34.3 an address of an Active customer or of staff is refused and nothing is sent; so is one's own")
    void should_refuseATakenAddress() {
        var ben = TestAccounts.uniqueEmail("ben");
        accounts.customer(ben, "Ben Okafor", true);
        var mira = TestAccounts.uniqueEmail("mira");
        accounts.invited(mira, "Mira Chen", Role.TEACHER);

        for (var taken : List.of(ben, mira.toUpperCase(java.util.Locale.ROOT), anaEmail)) {
            var answer = request(session, taken);
            assertType(answer, 409, "email-in-use");
        }
        assertThat(request(session, ben).json().get("detail").asString())
                .isEqualTo("This email address is already in use");
        assertThat(outbox.count()).isZero();
        assertThat(pending()).isEqualTo("none");
    }

    @Test
    @DisplayName("AC-34.4 a request naming another account than the session's changes and sends nothing; an address"
            + " that can't be stored is a field error")
    void should_onlyActForTheSession() {
        var benEmail = TestAccounts.uniqueEmail("ben");
        accounts.customer(benEmail, "Ben Okafor", true);
        var ben = signIn(benEmail, TestAccounts.PASSWORD);

        assertType(request(ben.namingAccount(ana), newEmail), 409, "different-account");
        for (var bad : new String[] {"", "ana@example", "äna@example.com", "a".repeat(250) + "@example.com"}) {
            assertType(request(session, bad), 400, "validation");
        }
        assertThat(outbox.count()).isZero();
        assertThat(addressOf(ana)).isEqualTo(anaEmail);
    }

    @Test
    @DisplayName("AC-34.5 a password set through a reset link ends the change")
    void should_cancelOnAReset() {
        var token = requested(newEmail);
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/password-resets", Map.of("email", anaEmail));
        org.awaitility.Awaitility.await().until(() -> !outbox.rowsTo(anaEmail).isEmpty());
        assertThat(visitor.post(
                                "/api/v1/auth/password-sets",
                                Map.of("token", outbox.latestToken(anaEmail), "newPassword", NEW_PASSWORD))
                        .status())
                .isEqualTo(204);

        assertType(confirm(token), 422, "link-superseded");
        assertThat(addressOf(ana)).isEqualTo(anaEmail);
    }

    @Test
    @DisplayName("AC-34.5 a password changed while signed in ends the change")
    void should_cancelOnAChange() {
        var token = requested(newEmail);

        assertThat(session.post(
                                "/api/v1/auth/password-change",
                                Map.of("currentPassword", TestAccounts.PASSWORD, "newPassword", NEW_PASSWORD))
                        .status())
                .isEqualTo(204);

        assertType(confirm(token), 422, "link-superseded");
        assertThat(addressOf(ana)).isEqualTo(anaEmail);
        assertThat(pending()).isEqualTo("none");
    }

    @Test
    @DisplayName("A reset link sent to the old address stops working once the change is confirmed")
    void should_endResetLinksOfTheOldAddress() {
        var token = requested(newEmail);
        new ApiSession(client).fetchCsrf().post("/api/v1/auth/password-resets", Map.of("email", anaEmail));
        org.awaitility.Awaitility.await().until(() -> !outbox.rowsTo(anaEmail).isEmpty());
        var reset = outbox.latestToken(anaEmail);

        assertThat(confirm(token).status()).isEqualTo(200);

        var use = new ApiSession(client)
                .fetchCsrf()
                .post("/api/v1/auth/password-sets", Map.of("token", reset, "newPassword", NEW_PASSWORD));
        assertType(use, 422, "link-superseded");
    }

    @Test
    @DisplayName("A request that waited behind a password reset leaves no link behind: its session has ended")
    void should_leaveNoLinkBehindAReset() throws Exception {
        new ApiSession(client).fetchCsrf().post("/api/v1/auth/password-resets", Map.of("email", anaEmail));
        org.awaitility.Awaitility.await().until(() -> !outbox.rowsTo(anaEmail).isEmpty());
        var reset = outbox.latestToken(anaEmail);
        var visitor = new ApiSession(client).fetchCsrf();
        Supplier<ApiSession.Answer> use =
                () -> visitor.post("/api/v1/auth/password-sets", Map.of("token", reset, "newPassword", NEW_PASSWORD));

        var answers = new LockWaits(jdbc, tx).behindRowOf(anaEmail, List.of(use, () -> request(session, newEmail)));

        assertThat(answers.get(0).status()).isEqualTo(204);
        assertType(answers.get(1), 401, "session-ended");
        assertThat(outbox.rowsTo(newEmail)).isEmpty();
        assertThat(one("select count(*) from account_tokens where purpose = 'CHANGE_EMAIL'"))
                .isEqualTo("0");
    }

    @Test
    @DisplayName("One link pressed twice at the same moment changes the address once; the second is told it was used")
    void should_useTheLinkOnce() throws Exception {
        var token = requested(newEmail);
        var first = new ApiSession(client).fetchCsrf();
        var second = new ApiSession(client).fetchCsrf();
        List<Supplier<ApiSession.Answer>> presses = List.of(
                () -> first.post(CONFIRM, Map.of("token", token)), () -> second.post(CONFIRM, Map.of("token", token)));

        var answers = new LockWaits(jdbc, tx).behindRowOf(anaEmail, presses);

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertType(answers.get(1), 422, "link-used");
    }

    @Test
    @DisplayName("AC-34.6 an unfinished sign-up with the address stays until the change is confirmed, then goes with"
            + " its link")
    void should_takeOverAnUnfinishedSignUp() {
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", newEmail, "adultConfirmed", true));
        var signUpLink = outbox.latestToken(newEmail);
        clock.advance(Duration.ofSeconds(1));
        var token = requested(newEmail);
        assertThat(one("select count(*) from accounts where email = ?", newEmail))
                .isEqualTo("1");
        assertThat(one("select status from accounts where email = ?", newEmail)).isEqualTo("UNCONFIRMED");

        assertThat(confirm(token).status()).isEqualTo(200);

        assertThat(addressOf(ana)).isEqualTo(newEmail);
        assertThat(one("select count(*) from accounts")).isEqualTo("1");
        var use = visitor.post("/api/v1/auth/password-sets", Map.of("token", signUpLink, "newPassword", NEW_PASSWORD));
        assertType(use, 422, "link-invalid");
    }

    @Test
    @DisplayName(
            "AC-34.6 if the password was set through the sign-up link first, the confirmation is refused, Ana keeps"
                    + " her address and her link stays unused")
    void should_refuseWhenTheSignUpFinishedFirst() {
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", newEmail, "adultConfirmed", true));
        var signUpLink = outbox.latestToken(newEmail);
        clock.advance(Duration.ofSeconds(1));
        var token = requested(newEmail);
        visitor.post("/api/v1/auth/password-sets", Map.of("token", signUpLink, "newPassword", NEW_PASSWORD));

        var answer = confirm(token);

        assertType(answer, 409, "email-in-use");
        assertThat(answer.json().get("detail").asString()).isEqualTo("This email address is already in use");
        assertThat(addressOf(ana)).isEqualTo(anaEmail);
        assertThat(one("select count(*) from account_tokens where purpose = 'CHANGE_EMAIL' and consumed_at is null"))
                .isEqualTo("1");
    }

    @Test
    @DisplayName("NFR-12 five emails an hour to one new address: the sixth at 59:59 is answered 202 and not sent, at"
            + " 60:00 it is; \"+\" variants share a count, and none of it blocks a sign-up")
    void should_limitPerNewAddress() {
        for (int i = 0; i < 5; i++) {
            assertThat(request(session, newEmail).status()).isEqualTo(202);
            clock.advance(Duration.ofSeconds(1));
        }
        var last = outbox.latestToken(newEmail);

        clock.set(NINE.plus(Duration.ofMinutes(59).plusSeconds(59)));
        var fresh = signIn(anaEmail, TestAccounts.PASSWORD);
        assertThat(request(fresh, newEmail).status()).isEqualTo(202);
        assertThat(outbox.rowsTo(newEmail)).hasSize(5);
        assertThat(outbox.latestToken(newEmail)).isEqualTo(last);

        clock.set(NINE.plus(Duration.ofHours(1)));
        assertThat(request(fresh, newEmail).status()).isEqualTo(202);
        assertThat(outbox.rowsTo(newEmail)).hasSize(6);

        var mailbox = TestAccounts.uniqueEmail("box").replace("@example.com", "");
        for (int i = 1; i <= 6; i++) {
            assertThat(request(fresh, mailbox + "+" + i + "@example.com").status())
                    .isEqualTo(202);
        }
        assertThat(outbox.rowsTo(mailbox + "+5@example.com")).hasSize(1);
        assertThat(outbox.rowsTo(mailbox + "+6@example.com")).isEmpty();
        // The plain address has its own count, and sign-ups another one.
        new ApiSession(client)
                .fetchCsrf()
                .post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", newEmail, "adultConfirmed", true));
        assertThat(outbox.rowsTo(newEmail)).hasSize(7);
    }

    @Test
    @DisplayName("NFR-12 a refused address takes no place")
    void should_countNothingForARefusal() {
        var ben = TestAccounts.uniqueEmail("ben");
        var benId = accounts.customer(ben, "Ben Okafor", true);
        for (int i = 0; i < 7; i++) {
            assertType(request(session, ben), 409, "email-in-use");
        }
        tx.executeWithoutResult(status ->
                jdbc.sql("delete from accounts where id = ?").param(benId).update());

        assertThat(request(session, ben).status()).isEqualTo(202);
        assertThat(outbox.rowsTo(ben)).hasSize(1);
    }

    @Test
    @DisplayName("FR-84 closing erases the emails to the new address, sent and waiting, and those to an address left"
            + " earlier; somebody else's email to the same address stays")
    void should_eraseAtClosure() {
        tx.executeWithoutResult(status -> jdbc.sql(
                        "insert into email_outbox (id, template, recipient_email, payload, status, next_attempt_at,"
                                + " finished_at) values (uuidv7(), 'BOOKING_CANCELLED', :to,"
                                + " '{\"name\":\"Ana Ruiz\"}', 'SENT', now(), now())")
                .param("to", anaEmail)
                .update());
        assertThat(confirm(requested(newEmail)).status()).isEqualTo(200);
        assertThat(outbox.rowsTo(anaEmail)).isEmpty();
        var third = TestAccounts.uniqueEmail("third");
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Uma Lee", "email", third, "adultConfirmed", true));
        requested(third);

        assertThat(session.post("/api/v1/me/closure", Map.of("password", TestAccounts.PASSWORD))
                        .status())
                .isEqualTo(204);

        assertThat(outbox.rowsTo(third))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("payload").toString()).doesNotContain("changeOf"));
        assertThat(one(
                        "select count(*) from email_outbox where payload::text like '%' || ? || '%' or recipient_email"
                                + " = ?",
                        ana.toString(), anaEmail))
                .isEqualTo("0");
    }
}
