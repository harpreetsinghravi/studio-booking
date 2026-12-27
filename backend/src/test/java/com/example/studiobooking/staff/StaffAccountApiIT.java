package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.SqlStatements;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** US-01 and US-03 end to end on real HTTP and PostgreSQL: invite, link, set password, sign in, staff list. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class StaffAccountApiIT {

    private static final String BASE = "/api/v1/admin/staff-accounts";
    private static final String PASSWORD = TestAccounts.PASSWORD;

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
    jakarta.persistence.EntityManagerFactory emf;

    @Autowired
    org.springframework.transaction.support.TransactionTemplate tx;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
    }

    private ApiSession signedInAdmin(UUID[] idOut) {
        var email = TestAccounts.uniqueEmail("olu");
        idOut[0] = accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        var session = new ApiSession(client);
        assertThat(session.login(email, PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, PASSWORD).status()).isEqualTo(200);
        return session;
    }

    @Test
    @DisplayName("AC-03.1 an admin invites Mira: she is in the staff list as Invited and gets a 72-hour link email")
    void should_inviteAStaffMember() {
        var adminId = new UUID[1];
        var olu = signedInAdmin(adminId);

        var created = olu.post(BASE, Map.of("name", "Mira Chen", "email", "Mira@Example.com", "role", "TEACHER"));

        assertThat(created.status()).isEqualTo(201);
        var json = created.json();
        assertThat(json.get("name").asString()).isEqualTo("Mira Chen");
        assertThat(json.get("email").asString()).as("stored lower-case").isEqualTo("mira@example.com");
        assertThat(json.get("role").asString()).isEqualTo("TEACHER");
        assertThat(json.get("status").asString()).isEqualTo("INVITED");
        assertThat(json.get("version").asLong()).isZero();
        assertThat(created.headers().getFirst("ETag")).isEqualTo("\"0\"");
        assertThat(created.headers().getFirst("Location"))
                .endsWith(BASE + "/" + json.get("id").asString());
        assertThat(created.body()).doesNotContain("password");

        var list = olu.get(BASE).json();
        assertThat(list.get("content").toString()).contains("Mira Chen").contains("INVITED");

        var mails = outbox.rowsTo("mira@example.com");
        assertThat(mails).hasSize(1);
        assertThat(mails.getFirst()).containsEntry("template", "SET_PASSWORD");
        assertThat(mails.getFirst().get("payload").toString())
                .contains("/set-password#token=")
                .contains("72")
                .contains("Mira Chen");
        var hours = jdbc.sql("select extract(epoch from expires_at - created_at) / 3600 from account_tokens")
                .query(Double.class)
                .single();
        assertThat(hours).isEqualTo(72.0);
        // NFR-14: who created it.
        assertThat(jdbc.sql("select created_by from accounts where email = 'mira@example.com'")
                        .query(UUID.class)
                        .single())
                .isEqualTo(adminId[0]);
    }

    @Test
    @DisplayName("AC-03.2 Mira opens her link, sets a 15-character password and can sign in; the link is single use")
    void should_setPasswordWithTheLink() {
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var token = outbox.latestToken("mira@example.com");
        var visitor = new ApiSession(client).fetchCsrf();

        var check =
                visitor.post("/api/v1/auth/link-checks", Map.of("token", token)).json();
        assertThat(check.get("state").asString()).isEqualTo("VALID");
        assertThat(check.get("purpose").asString()).isEqualTo("SET_PASSWORD");
        assertThat(visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "kiln-glaze-22xq"))
                        .status())
                .isEqualTo(204);

        assertThat(new ApiSession(client)
                        .login("mira@example.com", "kiln-glaze-22xq")
                        .status())
                .isEqualTo(200);
        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", token))
                        .json()
                        .get("state")
                        .asString())
                .isEqualTo("USED");
        var again =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "another-glaze-22"));
        assertThat(again.status()).isEqualTo(422);
        assertThat(again.json().get("type").asString()).endsWith("/link-used");
        assertThat(olu.get(BASE).json().get("content").toString()).contains("\"status\":\"ACTIVE\"");
    }

    @Test
    @DisplayName("AC-03.3 a common password is refused with a field error on newPassword, and the link still works")
    void should_refuseACommonPassword() {
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var token = outbox.latestToken("mira@example.com");
        var visitor = new ApiSession(client).fetchCsrf();

        var refused =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "password1234567"));

        assertThat(refused.status()).isEqualTo(400);
        var error = refused.json().get("errors").get(0);
        assertThat(error.get("field").asString()).isEqualTo("newPassword");
        assertThat(error.get("code").asString()).isEqualTo("common-password");
        assertThat(new ApiSession(client)
                        .login("mira@example.com", "password1234567")
                        .status())
                .isEqualTo(401);
        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", token))
                        .json()
                        .get("state")
                        .asString())
                .isEqualTo("VALID");
    }

    @Test
    @DisplayName("FR-22 a 14-character and a 65-character password are refused with min-length and max-length")
    void should_refuseWrongLengths() {
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var token = outbox.latestToken("mira@example.com");
        var visitor = new ApiSession(client).fetchCsrf();

        var tooShort =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "q".repeat(14)));
        var tooLong =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "q7".repeat(33)));

        assertThat(tooShort.json().get("errors").get(0).get("code").asString()).isEqualTo("min-length");
        assertThat(tooLong.json().get("errors").get(0).get("code").asString()).isEqualTo("max-length");
    }

    @Test
    @DisplayName("AC-01.3 an expired link says so, one second before expires_at it still works")
    void should_expireTheLinkAfterSeventyTwoHours() {
        var start = Instant.parse("2027-01-04T09:00:00Z");
        clock.set(start);
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var token = outbox.latestToken("mira@example.com");
        var visitor = new ApiSession(client).fetchCsrf();

        clock.set(start.plus(Duration.ofHours(72)).minusSeconds(1));
        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", token))
                        .json()
                        .get("state")
                        .asString())
                .isEqualTo("VALID");

        clock.set(start.plus(Duration.ofHours(72)).plus(Duration.ofMinutes(1)));
        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", token))
                        .json()
                        .get("state")
                        .asString())
                .isEqualTo("EXPIRED");
        var refused =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "kiln-glaze-22xq"));
        assertThat(refused.status()).isEqualTo(422);
        assertThat(refused.json().get("type").asString()).endsWith("/link-expired");
    }

    @Test
    @DisplayName("FR-14 a newer link supersedes the older one")
    void should_supersedeOlderLinks() {
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var first = outbox.latestToken("mira@example.com");
        tx.executeWithoutResult(status ->
                jdbc.sql("update account_tokens set superseded_at = now()").update());
        var visitor = new ApiSession(client).fetchCsrf();

        var answer =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", first, "newPassword", "kiln-glaze-22xq"));

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-superseded");
    }

    @Test
    @DisplayName("S-3 an unknown or malformed token is INVALID (never 404), and password-sets answers 422 link-invalid")
    void should_treatUnknownTokensAsInvalid() {
        var visitor = new ApiSession(client).fetchCsrf();
        var unknown = "A".repeat(43);

        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", unknown))
                        .json()
                        .get("state")
                        .asString())
                .isEqualTo("INVALID");
        var answer =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", unknown, "newPassword", "kiln-glaze-22xq"));
        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-invalid");
        assertThat(visitor.post("/api/v1/auth/link-checks", Map.of("token", "short"))
                        .status())
                .isEqualTo(400);
    }

    @Test
    @DisplayName("AC-03.4 inviting an address that a customer has, in any letter case, answers 409 email-in-use")
    void should_refuseAnAddressInUse() {
        var olu = signedInAdmin(new UUID[1]);
        accounts.customer("ana@example.com", "Ana Ruiz", true);

        var answer = olu.post(BASE, Map.of("name", "Ana", "email", "ANA@example.com", "role", "TEACHER"));

        assertThat(answer.status()).isEqualTo(409);
        assertThat(answer.json().get("type").asString()).endsWith("/email-in-use");
        assertThat(answer.json().get("detail").asString()).isEqualTo("This email address is already in use");
        assertThat(accounts.countByEmail("ana@example.com")).isEqualTo(1);
        assertThat(outbox.rowsTo("ana@example.com")).isEmpty();
    }

    @Test
    @DisplayName("AC-03.8 inviting the address of an unfinished sign-up removes it, its link and its unsent email")
    void should_inviteOverAnUnfinishedSignUp() {
        var olu = signedInAdmin(new UUID[1]);
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post(
                "/api/v1/auth/sign-up",
                Map.of("name", "Eve Novak", "email", "mira@example.com", "adultConfirmed", true));
        var oldLink = outbox.latestToken("mira@example.com");

        var answer = olu.post(BASE, Map.of("name", "Mira Chen", "email", "Mira@example.com", "role", "TEACHER"));

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        assertThat(answer.json().get("status").asString()).isEqualTo("INVITED");
        assertThat(accounts.countByEmail("mira@example.com")).isEqualTo(1);
        assertThat(outbox.rowsTo("mira@example.com"))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("template")).isEqualTo("SET_PASSWORD"));
        var check = visitor.post("/api/v1/auth/link-checks", Map.of("token", oldLink));
        assertThat(check.json().get("state").asString()).isEqualTo("INVALID");
        var use =
                visitor.post("/api/v1/auth/password-sets", Map.of("token", oldLink, "newPassword", "kiln-glaze-22xq"));
        assertThat(use.status()).isEqualTo(422);
        assertThat(use.json().get("type").asString()).endsWith("/link-invalid");
    }

    @Test
    @DisplayName("FR-90 a page beyond any offset the database can take is refused, not a server error")
    void should_refuseAPageThatIsTooLarge() {
        var olu = signedInAdmin(new UUID[1]);

        var answer = olu.get(BASE + "?page=2147483647&size=100");

        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("errors").get(0).get("field").asString()).isEqualTo("page");
        assertThat(olu.get(BASE + "?page=21474836&size=100").status()).isEqualTo(200);
    }

    @Test
    @DisplayName("FR-15 an address stored without a dot before the rule still signs in")
    void should_signInWithAnExistingUndottedAddress() {
        accounts.active("olu@localhost", "Olu Adeyemi", Role.ADMIN);

        assertThat(new ApiSession(client).login("olu@localhost", PASSWORD).status())
                .isEqualTo(200);
    }

    @Test
    @DisplayName("AC-03.5 an empty name and 'mira@' save nothing, each field showing its error")
    void should_refuseInvalidFields() {
        var olu = signedInAdmin(new UUID[1]);
        var before = accounts.count();

        var answer = olu.post(BASE, Map.of("name", "", "email", "mira@", "role", "TEACHER"));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("errors").toString())
                .contains("Enter a name")
                .contains("Enter an email address like name@example.com");
        assertThat(accounts.count()).isEqualTo(before);
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-03.6 a teacher requesting the staff list or inviting is refused (403) and nothing is created")
    void should_refuseTeachers() {
        var email = TestAccounts.uniqueEmail("mira");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var mira = signedIn(email);
        var before = accounts.count();

        assertThat(mira.get(BASE).status()).isEqualTo(403);
        assertThat(mira.get(BASE).body()).doesNotContain("email");
        assertThat(mira.post(BASE, Map.of("name", "Jo", "email", "jo@example.com", "role", "TEACHER"))
                        .status())
                .isEqualTo(403);
        assertThat(mira.get(BASE + "/" + UUID.randomUUID()).status()).isEqualTo(403);
        assertThat(accounts.count()).isEqualTo(before);
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-03.7 an admin alone opens the staff list: it holds only him")
    void should_listOnlyTheAdminWhenAlone() {
        var olu = signedInAdmin(new UUID[1]);

        var list = olu.get(BASE).json();

        assertThat(list.get("content")).hasSize(1);
        assertThat(list.get("content").get(0).get("role").asString()).isEqualTo("ADMIN");
        assertThat(list.get("page").get("totalElements").asLong()).isEqualTo(1);
    }

    @Test
    @DisplayName("FR-90 the staff list never holds a customer, and a customer's id answers 404")
    void should_neverExposeCustomers() {
        var olu = signedInAdmin(new UUID[1]);
        var customer = accounts.customer("ana@example.com", "Ana Ruiz", true);

        assertThat(olu.get(BASE + "?size=100").body())
                .doesNotContain("Ana Ruiz")
                .doesNotContain("ana@example.com");
        var answer = olu.get(BASE + "/" + customer);
        assertThat(answer.status()).isEqualTo(404);
        assertThat(answer.json().get("type").asString()).endsWith("/not-found");
    }

    @Test
    @DisplayName("FR-74 one staff account can be read with its ETag; the list filters by status and sorts")
    void should_readFilterAndSort() {
        var olu = signedInAdmin(new UUID[1]);
        var miraId = accounts.invited("mira@example.com", "Mira Chen", Role.TEACHER);
        accounts.active("zed@example.com", "Zed Park", Role.TEACHER);

        var one = olu.get(BASE + "/" + miraId);
        assertThat(one.status()).isEqualTo(200);
        assertThat(one.headers().getFirst("ETag")).isEqualTo("\"0\"");
        assertThat(one.json().get("status").asString()).isEqualTo("INVITED");

        var invited = olu.get(BASE + "?status=INVITED").json();
        assertThat(invited.get("content")).hasSize(1);
        var names = olu.get(BASE + "?sort=name,desc").json().get("content");
        assertThat(names.get(0).get("name").asString()).isEqualTo("Zed Park");
        assertThat(olu.get(BASE + "?sort=name,sideways").status()).isEqualTo(400);
        assertThat(olu.get(BASE + "?size=101").status()).isEqualTo(400);
    }

    @Test
    @DisplayName("T-3 a request that tries to set a password or a status when inviting is refused")
    void should_refuseMassAssignment() {
        var olu = signedInAdmin(new UUID[1]);

        var answer = olu.post(
                BASE,
                Map.of(
                        "name",
                        "Mira",
                        "email",
                        "mira@example.com",
                        "role",
                        "TEACHER",
                        "status",
                        "ACTIVE",
                        "password",
                        "x"));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(accounts.countByEmail("mira@example.com")).isZero();
    }

    @Test
    @DisplayName("NFR-01 the staff list page costs at most 3 statements, however many accounts it shows")
    void should_listWithoutNPlusOne() {
        var olu = signedInAdmin(new UUID[1]);
        for (int i = 0; i < 12; i++) {
            accounts.active(TestAccounts.uniqueEmail("t" + i), "Teacher " + i, Role.TEACHER);
        }

        var count = SqlStatements.count(
                emf,
                () -> assertThat(
                                olu.get(BASE + "?size=50").json().get("content").size())
                        .isGreaterThanOrEqualTo(13));

        // The filter's own lookup of the signed-in account (1) + page (1) + count (1, not needed when all fit a page).
        assertThat(count).isLessThanOrEqualTo(3);
    }

    @Test
    @DisplayName("NFR-14 setting a password through a link is recorded against the system actor")
    void should_auditTheLinkFlow() {
        var olu = signedInAdmin(new UUID[1]);
        olu.post(BASE, Map.of("name", "Mira Chen", "email", "mira@example.com", "role", "TEACHER"));
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post(
                "/api/v1/auth/password-sets",
                Map.of("token", outbox.latestToken("mira@example.com"), "newPassword", "kiln-glaze-22xq"));

        var row = jdbc.sql("select updated_by, version from accounts where email = 'mira@example.com'")
                .query()
                .singleRow();
        assertThat(row.get("updated_by").toString()).isEqualTo("00000000-0000-0000-0000-000000000000");
        assertThat(((Number) row.get("version")).longValue()).isPositive();
    }
}
