package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * ADR-004 §9, the race table: whatever claims an address at the same moment, exactly one holder stays, nobody gets a
 * 500 and an Active customer is never removed. Each order is forced with a held lock, then raced unordered.
 */
@HttpIntegrationTest
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.bootstrap.admin-email=owner@example.com"})
class AddressClaimConcurrencyIT {

    private static final String STAFF = "/api/v1/admin/staff-accounts";
    private static final String PASSWORD = "kiln-glaze-22xq";
    private static final int ROUNDS = 15;

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    StaffAccountStore store;

    @Autowired
    FirstAdminInvitation firstAdmin;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private ApiSession admin;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
        admin = signedInAdmin(TestAccounts.uniqueEmail("olu"));
    }

    private ApiSession signedInAdmin(String email) {
        accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private Supplier<ApiSession.Answer> invite(ApiSession by, String email) {
        return () -> by.post(STAFF, Map.of("name", "Mira Chen", "email", email, "role", "TEACHER"));
    }

    private Supplier<ApiSession.Answer> signUp(String email) {
        var session = visitor();
        return () -> session.post(
                "/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", email, "adultConfirmed", true));
    }

    private Supplier<ApiSession.Answer> use(String token) {
        var session = visitor();
        return () -> session.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", PASSWORD));
    }

    private String signedUp() {
        var email = TestAccounts.uniqueEmail("mira");
        assertThat(signUp(email).get().status()).isEqualTo(201);
        return email;
    }

    private LockWaits locks() {
        return new LockWaits(jdbc, tx);
    }

    /** The one row with this address: its role and status. */
    private String holder(String email) {
        return tx.execute(status -> jdbc.sql("select role || ' ' || status from accounts where email = :email")
                .param("email", email)
                .query(String.class)
                .single());
    }

    private void assertInvited(String email) {
        assertThat(holder(email)).isEqualTo("TEACHER INVITED");
        assertThat(outbox.rowsTo(email))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("template")).isEqualTo("SET_PASSWORD"));
    }

    private static void assertType(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    @Test
    @DisplayName("AC-03.8 invitation before the use of the sign-up link: the sign-up is gone, the link invalid")
    void should_removeTheSignUp_whenTheInvitationIsFirst() throws Exception {
        var email = signedUp();
        var token = outbox.latestToken(email);

        var answers = locks().behindRowOf(email, List.of(invite(admin, email), use(token)));

        assertThat(answers.get(0).status()).isEqualTo(201);
        assertType(answers.get(1), 422, "link-invalid");
        assertInvited(email);
    }

    @Test
    @DisplayName("AC-03.8 the use of the link before the invitation: the account is Active and the invitation 409")
    void should_refuseTheInvitation_whenTheLinkIsUsedFirst() throws Exception {
        var email = signedUp();
        var token = outbox.latestToken(email);

        var answers = locks().behindRowOf(email, List.of(use(token), invite(admin, email)));

        assertThat(answers.get(0).status()).isEqualTo(204);
        assertType(answers.get(1), 409, "email-in-use");
        assertThat(holder(email)).isEqualTo("CUSTOMER ACTIVE");
    }

    @Test
    @DisplayName("AC-03.8 invitation and use of the link at once (x15)")
    void should_keepOneHolder_whenInvitationAndUseRace() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            var email = signedUp();
            var token = outbox.latestToken(email);

            var answers = LockWaits.together(List.of(invite(admin, email), use(token)));

            if (answers.get(1).status() == 204) {
                assertType(answers.get(0), 409, "email-in-use");
                assertThat(holder(email)).isEqualTo("CUSTOMER ACTIVE");
            } else {
                assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 422);
                assertInvited(email);
            }
        }
    }

    @Test
    @DisplayName("AC-03.8 invitation before a repeated sign-up: the address is staff, the sign-up gets 409")
    void should_refuseTheRepeatedSignUp_whenTheInvitationIsFirst() throws Exception {
        var email = signedUp();

        var answers = locks().behindRowOf(email, List.of(invite(admin, email), signUp(email)));

        assertThat(answers.get(0).status()).isEqualTo(201);
        assertType(answers.get(1), 409, "email-in-use");
        assertInvited(email);
    }

    @Test
    @DisplayName("AC-03.8 a repeated sign-up before the invitation: the invitation removes it")
    void should_removeTheRepeatedSignUp_whenItIsFirst() throws Exception {
        var email = signedUp();

        var answers = locks().behindRowOf(email, List.of(signUp(email), invite(admin, email)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 201);
        assertInvited(email);
    }

    @Test
    @DisplayName("AC-03.8 invitation before a first sign-up: the sign-up loses the index, runs again and gets 409")
    void should_refuseTheFirstSignUp_whenTheInvitationIsFirst() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");

        var answers = locks().behind(() -> store.invite("Mira Chen", email, StaffRole.TEACHER), List.of(signUp(email)));

        assertType(answers.get(0), 409, "email-in-use");
        assertInvited(email);
    }

    @Test
    @DisplayName("AC-03.8 a first sign-up before the invitation: the invitation runs again and removes it")
    void should_removeTheFirstSignUp_whenItIsFirst() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");

        var answers = locks().behind(() -> accounts.customer(email, "Eve Novak", false), List.of(invite(admin, email)));

        assertThat(answers.get(0).status()).isEqualTo(201);
        assertInvited(email);
    }

    @Test
    @DisplayName("AC-03.8 invitation against a first and against a repeated sign-up at once (x15 each)")
    void should_keepOneHolder_whenInvitationAndSignUpRace() throws Exception {
        for (int round = 0; round < ROUNDS * 2; round++) {
            var email = round < ROUNDS ? TestAccounts.uniqueEmail("first") : signedUp();

            var answers = LockWaits.together(List.of(invite(admin, email), signUp(email)));

            assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(201);
            assertThat(answers.get(1).status()).isIn(201, 409);
            assertInvited(email);
        }
    }

    @Test
    @DisplayName("AC-03.4 two invitations for one address, forced and at once (x15): one 201, one 409")
    void should_inviteOnce() throws Exception {
        var other = signedInAdmin(TestAccounts.uniqueEmail("ada"));
        var forced = TestAccounts.uniqueEmail("forced");
        var second = locks().behind(
                        () -> store.invite("Mira Chen", forced, StaffRole.TEACHER), List.of(invite(other, forced)));
        assertType(second.get(0), 409, "email-in-use");
        for (int round = 0; round < ROUNDS; round++) {
            var email = round % 2 == 0 ? TestAccounts.uniqueEmail("twice") : signedUp();

            var answers = LockWaits.together(List.of(invite(admin, email), invite(other, email)));

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactlyInAnyOrder(201, 409);
            assertInvited(email);
        }
    }

    @Test
    @DisplayName("AC-03.4 two admins inviting each other's address get 409 both, never waiting for the other (x15)")
    void should_refuseBothAdmins() throws Exception {
        var oluEmail = TestAccounts.uniqueEmail("olu2");
        var olu = signedInAdmin(oluEmail);
        var adaEmail = TestAccounts.uniqueEmail("ada");
        var ada = signedInAdmin(adaEmail);

        // Forced: the holder's row stays locked while the other admin asks for it; a lock on it would end in 503.
        for (var held : List.of(Map.entry(oluEmail, ada), Map.entry(adaEmail, olu))) {
            tx.executeWithoutResult(status -> {
                jdbc.sql("select id from accounts where email = :email for update")
                        .param("email", held.getKey())
                        .query(java.util.UUID.class)
                        .single();
                var answer = java.util.concurrent.CompletableFuture.supplyAsync(invite(held.getValue(), held.getKey()))
                        .join();
                assertType(answer, 409, "email-in-use");
            });
        }
        for (int round = 0; round < ROUNDS; round++) {
            var answers = LockWaits.together(List.of(invite(olu, adaEmail), invite(ada, oluEmail)));

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(409, 409);
        }
    }

    @Test
    @DisplayName("AC-01.5 the first admin takes an address over from a sign-up that is being stored at that moment")
    void should_inviteTheFirstAdmin_whenASignUpIsInFlight() throws Exception {
        accounts.reset();
        var email = "owner@example.com";

        locks().behind(() -> accounts.customer(email, "Eve Novak", false), List.of((Supplier<Boolean>) () -> {
            firstAdmin.run();
            return true;
        }));

        assertThat(holder(email)).isEqualTo("ADMIN INVITED");
        assertThat(accounts.count()).isEqualTo(1);
    }

    /** An Active customer who has asked to change to {@code newEmail}, and the token of the link sent there. */
    private record Change(String oldEmail, ApiSession session, String token) {}

    private Change asked(String newEmail) {
        var oldEmail = TestAccounts.uniqueEmail("ana");
        accounts.customer(oldEmail, "Ana Ruiz", true);
        var session = new ApiSession(client);
        assertThat(session.login(oldEmail, TestAccounts.PASSWORD).status()).isEqualTo(200);
        assertThat(session.post("/api/v1/me/email-change", Map.of("newEmail", newEmail))
                        .status())
                .isEqualTo(202);
        return new Change(oldEmail, session, outbox.latestToken(newEmail));
    }

    private Supplier<ApiSession.Answer> confirm(Change change) {
        var session = visitor();
        return () -> session.post("/api/v1/auth/email-confirmations", Map.of("token", change.token()));
    }

    private void assertChanged(Change change, String newEmail) {
        assertThat(holder(newEmail)).isEqualTo("CUSTOMER ACTIVE");
        assertThat(accounts.countByEmail(change.oldEmail())).isZero();
    }

    private void assertKept(Change change) {
        assertThat(holder(change.oldEmail())).isEqualTo("CUSTOMER ACTIVE");
    }

    @Test
    @DisplayName(
            "AC-34.6 confirming a change before the use of the sign-up link: the sign-up is gone, the link invalid")
    void should_removeTheSignUp_whenTheChangeIsFirst() throws Exception {
        var email = signedUp();
        var token = outbox.latestToken(email);
        var change = asked(email);

        var answers = locks().behindRowOf(email, List.of(confirm(change), use(token)));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertType(answers.get(1), 422, "link-invalid");
        assertChanged(change, email);
    }

    @Test
    @DisplayName("AC-34.6 the use of the link first: the confirmation is refused and the old address stays")
    void should_refuseTheChange_whenTheLinkIsUsedFirst() throws Exception {
        var email = signedUp();
        var token = outbox.latestToken(email);
        var change = asked(email);

        var answers = locks().behindRowOf(email, List.of(use(token), confirm(change)));

        assertThat(answers.get(0).status()).isEqualTo(204);
        assertType(answers.get(1), 409, "email-in-use");
        assertKept(change);
    }

    @Test
    @DisplayName("AC-34.6 a repeated sign-up before and after the confirmation")
    void should_decideBesideARepeatedSignUp() throws Exception {
        var first = signedUp();
        var change = asked(first);
        var answers = locks().behindRowOf(first, List.of(confirm(change), signUp(first)));
        assertThat(answers.get(0).status()).isEqualTo(200);
        assertType(answers.get(1), 409, "email-in-use");
        assertChanged(change, first);

        var second = signedUp();
        var later = asked(second);
        var others = locks().behindRowOf(second, List.of(signUp(second), confirm(later)));
        assertThat(others).extracting(ApiSession.Answer::status).containsExactly(201, 200);
        assertChanged(later, second);
    }

    @Test
    @DisplayName("AC-34.6 a staff invitation before and after the confirmation")
    void should_decideBesideAnInvitation() throws Exception {
        var first = signedUp();
        var change = asked(first);
        var answers = locks().behindRowOf(first, List.of(confirm(change), invite(admin, first)));
        assertThat(answers.get(0).status()).isEqualTo(200);
        assertType(answers.get(1), 409, "email-in-use");
        assertChanged(change, first);

        var second = signedUp();
        var later = asked(second);
        var others = locks().behindRowOf(second, List.of(invite(admin, second), confirm(later)));
        assertThat(others.get(0).status()).isEqualTo(201);
        assertType(others.get(1), 409, "email-in-use");
        assertKept(later);
        assertInvited(second);
    }

    @Test
    @DisplayName("AC-34.6 a first sign-up being stored: the confirmation loses the index, runs again and removes it")
    void should_runTheChangeAgain() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");
        var change = asked(email);

        var answers = locks().behind(() -> accounts.customer(email, "Eve Novak", false), List.of(confirm(change)));

        assertThat(answers.get(0).status()).as(answers.get(0).body()).isEqualTo(200);
        assertChanged(change, email);
    }

    @Test
    @DisplayName("AC-34.6 two customers confirming the same address at once (x15): one holder, the loser gets 409 and"
            + " keeps the old address")
    void should_keepOneHolderOfTwoChanges() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            clock.advance(java.time.Duration.ofHours(1));
            var email = round % 2 == 0 ? TestAccounts.uniqueEmail("both") : signedUp();
            var first = asked(email);
            var second = asked(email);

            var answers = LockWaits.together(List.of(confirm(first), confirm(second)));

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactlyInAnyOrder(200, 409);
            assertChanged(answers.get(0).status() == 200 ? first : second, email);
            assertKept(answers.get(0).status() == 200 ? second : first);
        }
    }

    @Test
    @DisplayName("AC-34.6 two customers asking for each other's address at once get 409 both, never 503")
    void should_refuseBothCustomers() throws Exception {
        var anaEmail = TestAccounts.uniqueEmail("ana");
        accounts.customer(anaEmail, "Ana Ruiz", true);
        var benEmail = TestAccounts.uniqueEmail("ben");
        accounts.customer(benEmail, "Ben Okafor", true);
        var ana = new ApiSession(client);
        var ben = new ApiSession(client);
        ana.login(anaEmail, TestAccounts.PASSWORD);
        ben.login(benEmail, TestAccounts.PASSWORD);
        for (int round = 0; round < ROUNDS; round++) {
            var answers = LockWaits.together(List.<Supplier<ApiSession.Answer>>of(
                    () -> ana.post("/api/v1/me/email-change", Map.of("newEmail", benEmail)),
                    () -> ben.post("/api/v1/me/email-change", Map.of("newEmail", anaEmail))));

            assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(409, 409);
        }
    }
}
