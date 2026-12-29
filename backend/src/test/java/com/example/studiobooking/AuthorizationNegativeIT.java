package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import io.swagger.v3.core.util.Yaml31;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.function.Executable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.json.JsonMapper;

/**
 * NFR-13, generated from the contract (architecture §4.3): for every implemented operation, every role that
 * {@code x-roles} leaves out is refused, and every {@code x-ownership} rule has a negative test. A new endpoint is
 * picked up by itself; one with an ownership rule and no test here fails the build.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class AuthorizationNegativeIT {

    private static final Path CONTRACT = Path.of("..", "docs", "design", "api", "openapi.yaml");
    private static final String SECRET_TITLE = "Invitation-only raku firing";
    private static final String VISITOR = "VISITOR";
    private static final List<String> ACTORS = List.of(VISITOR, "CUSTOMER", "TEACHER", "ADMIN");

    private record Op(String id, String method, String path, Set<String> roles, String ownership) {}

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    private static List<Op> contract() throws IOException {
        var yaml = JsonMapper.builder()
                .build()
                .readTree(Yaml31.mapper().readTree(CONTRACT.toFile()).toString());
        var operations = new ArrayList<Op>();
        for (var path : yaml.get("paths").properties()) {
            for (var method : path.getValue().properties()) {
                var operation = method.getValue();
                if (!operation.has("operationId")) {
                    continue;
                }
                operations.add(new Op(
                        operation.get("operationId").asString(),
                        method.getKey().toUpperCase(java.util.Locale.ROOT),
                        "/api/v1" + path.getKey(),
                        operation
                                .get("x-roles")
                                .valueStream()
                                .map(role -> role.asString())
                                .collect(Collectors.toSet()),
                        operation.get("x-ownership").asString()));
            }
        }
        return operations;
    }

    private Set<String> implemented() {
        return mappings.getHandlerMethods().keySet().stream()
                .flatMap(info -> info.getMethodsCondition().getMethods().stream()
                        .flatMap(method -> info.getPatternValues().stream().map(path -> method + " " + path)))
                .collect(Collectors.toSet());
    }

    private ApiSession signedIn(String actor) {
        var session = new ApiSession(client).fetchCsrf();
        if (!VISITOR.equals(actor)) {
            var email = TestAccounts.uniqueEmail(actor.toLowerCase(java.util.Locale.ROOT));
            if ("CUSTOMER".equals(actor)) {
                accounts.customer(email, "Ana Ruiz", true);
            } else {
                accounts.active(email, "Mira Chen", Role.valueOf(actor));
            }
            assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        }
        return session;
    }

    @TestFactory
    @DisplayName("NFR-13 every role the contract leaves out is refused")
    List<DynamicTest> rolesLeftOutAreRefused() throws IOException {
        var staffId = accounts.active(TestAccounts.uniqueEmail("target"), "Jo Park", Role.TEACHER);
        var implemented = implemented();
        var tests = new ArrayList<DynamicTest>();
        for (var op : contract()) {
            if (!implemented.contains(op.method() + " " + op.path())) {
                continue;
            }
            for (var actor : ACTORS) {
                if (!op.roles().contains(actor)) {
                    tests.add(dynamicTest(op.id() + " refuses " + actor, () -> assertRefused(op, actor, staffId)));
                }
            }
        }
        assertThat(tests).as("the contract has role-restricted operations").isNotEmpty();
        return tests;
    }

    /** A class whose title and counts must reach nobody who is refused. */
    private UUID rosterClass(UUID teacherId) {
        var id = classes.scheduled(teacherId, SECRET_TITLE, "2099-01-16T10:00", 8);
        classes.book(id, 5);
        tx.executeWithoutResult(status -> classes.waiting(id, 2));
        return id;
    }

    private void assertRefused(Op op, String actor, UUID staffId) {
        var classId = rosterClass(staffId);
        var path = op.path().replace("{staffId}", staffId.toString()).replace("{classId}", classId.toString());
        path = path.replace("{bookingId}", bookingOn(classId).toString());
        path = path.replace("{entryId}", entryOn(classId).toString());
        assertThat(path).as("give this path parameter a value").doesNotContain("{");
        if ("listMyBookingItems".equals(op.id())) {
            path += "?scope=UPCOMING";
        }
        if ("listStaffClasses".equals(op.id())) {
            path += "?period=UPCOMING";
        }
        if ("searchCustomers".equals(op.id())) {
            path += "?q=fixture";
        }
        // A request that would succeed for staff, so only the role can refuse it.
        Object body = "GET".equals(op.method()) || "DELETE".equals(op.method())
                ? null
                : "markAttendance".equals(op.id())
                        ? Map.of("value", "ATTENDED")
                        : "bookForCustomer".equals(op.id()) || "addToWaitlistForCustomer".equals(op.id())
                                ? Map.of("customerId", stranger().toString())
                                : "createMyBooking".equals(op.id()) || "joinWaitlist".equals(op.id())
                                        ? Map.of("classId", classId.toString())
                                        : op.path().contains("classes")
                                                ? classInput(staffId)
                                                : Map.of("name", "Eve", "email", "eve@example.com", "role", "ADMIN");

        var answer = signedIn(actor).exchange(op.method(), path, body, Map.of("If-Match", "\"0\""));

        var visitor = VISITOR.equals(actor);
        assertThat(answer.status()).isEqualTo(visitor ? 401 : 403);
        assertThat(answer.json().get("type").asString()).endsWith(visitor ? "/unauthenticated" : "/forbidden");
        assertThat(accounts.countByEmail("eve@example.com")).isZero();
        assertThat(answer.body()).doesNotContain(SECRET_TITLE).doesNotContain("Jo Park");
        assertThat(titleOf(classId)).isEqualTo(SECRET_TITLE);
        assertThat(confirmedOn(classId)).isEqualTo(5);
        assertThat(waitingOn(classId)).isEqualTo(2);
    }

    private UUID bookingOn(UUID classId) {
        return tx.execute(status -> jdbc.sql("select id from bookings where class_id = :id limit 1")
                .param("id", classId)
                .query(UUID.class)
                .single());
    }

    private UUID entryOn(UUID classId) {
        return tx.execute(status -> jdbc.sql("select id from waitlist_entries where class_id = :id limit 1")
                .param("id", classId)
                .query(UUID.class)
                .single());
    }

    private long confirmedOn(UUID classId) {
        return tx.execute(
                status -> jdbc.sql("select count(*) from bookings where class_id = :id and status = 'CONFIRMED'")
                        .param("id", classId)
                        .query(Long.class)
                        .single());
    }

    private long waitingOn(UUID classId) {
        return tx.execute(
                status -> jdbc.sql("select count(*) from waitlist_entries where class_id = :id and status = 'WAITING'")
                        .param("id", classId)
                        .query(Long.class)
                        .single());
    }

    private static Map<String, Object> classInput(UUID teacherId) {
        return Map.of(
                "title",
                "Taken over",
                "description",
                "Should never be stored at all.",
                "startLocal",
                "2099-01-16T10:00",
                "durationMinutes",
                120,
                "teacherId",
                teacherId.toString(),
                "capacity",
                8);
    }

    private String titleOf(UUID classId) {
        return tx.execute(status -> jdbc.sql("select title from classes where id = :id")
                .param("id", classId)
                .query(String.class)
                .single());
    }

    @TestFactory
    @DisplayName("NFR-13 every ownership rule in the contract has a negative test")
    List<DynamicTest> ownershipRulesHold() throws IOException {
        Map<String, Executable> rules = Map.ofEntries(
                Map.entry("logout", this::signOutEndsOnlyTheCallersSession),
                Map.entry("getCurrentUser", this::currentUserIsTheCallersOwn),
                Map.entry("checkLink", this::anUnheldTokenTellsNothing),
                Map.entry("setPasswordWithLink", this::anUnheldTokenSetsNothing),
                Map.entry("listStaffAccounts", this::customersAreNeverListed),
                Map.entry("getStaffAccount", this::aCustomerIdIsNotFound),
                Map.entry("changeStaffRole", this::aCustomersRoleCantBeChanged),
                Map.entry("deactivateStaff", this::deactivationReachesNoCustomerAndNeverTheCaller),
                Map.entry("listStaffClasses", this::everyStaffMemberSeesEveryClassAndNoNames),
                Map.entry("getStaffClass", this::anotherTeachersClassCanBeRead),
                Map.entry("updateClass", this::anotherTeachersClassCanBeEdited),
                Map.entry("deleteClass", this::anotherTeachersClassCanBeDeleted),
                Map.entry("resendEmailConfirmation", this::resendReachesOnlyTheTokensAccount),
                Map.entry("createMyBooking", this::aBookingIsAlwaysTheCallersOwn),
                Map.entry("joinWaitlist", this::aJoinIsAlwaysTheCallersOwn),
                Map.entry("getMyWaitlistEntry", this::anotherCustomersEntryIsNotFound),
                Map.entry("leaveWaitlist", this::anotherCustomersEntryCantBeLeft),
                Map.entry("getMyClassState", this::theClassStateIsTheCallersOwn),
                Map.entry("listMyBookingItems", this::myBookingsAreOnlyMine),
                Map.entry("getMyBooking", this::anothersBookingIsNotFound),
                Map.entry("cancelMyBooking", this::anothersBookingCantBeCancelled),
                Map.entry("getRoster", this::everyStaffMemberSeesEveryRoster),
                Map.entry("cancelBookingForCustomer", this::everyStaffMemberCancelsAnyBooking),
                Map.entry("cancelClass", this::everyStaffMemberCancelsAnyClass),
                Map.entry("getClassWaitlist", this::everyStaffMemberSeesEveryWaitlist),
                Map.entry("markAttendance", this::everyStaffMemberMarksAnyConfirmedBooking),
                Map.entry("searchCustomers", this::theSearchFindsNoStaffAndNoUnconfirmed),
                Map.entry("bookForCustomer", this::staffBookOnlyActiveCustomers),
                Map.entry("addToWaitlistForCustomer", this::staffWaitlistOnlyActiveCustomers),
                Map.entry("getMyProfile", this::theProfileIsTheCallersOwn),
                Map.entry("updateMyProfile", this::anothersProfileCantBeChanged),
                Map.entry("downloadMyData", this::theExportIsTheCallersOwn),
                Map.entry("closeMyAccount", this::anothersAccountCantBeClosed),
                Map.entry("changePassword", this::onlyOnesOwnPasswordChanges),
                Map.entry("requestEmailChange", this::anothersAddressCantBeChanged),
                Map.entry("confirmEmail", this::anUnheldTokenChangesNoAddress));
        var implemented = implemented();
        var tests = new ArrayList<DynamicTest>();
        for (var op : contract()) {
            if (implemented.contains(op.method() + " " + op.path())
                    && !op.ownership().startsWith("none")) {
                var rule = rules.get(op.id());
                assertThat(rule)
                        .as("no ownership test for %s: %s", op.id(), op.ownership())
                        .isNotNull();
                tests.add(dynamicTest(op.id() + ": " + op.ownership(), rule));
            }
        }
        return tests;
    }

    private void onlyOnesOwnPasswordChanges() {
        var other = stranger();
        var before = hashOf(other);
        var caller = signedIn("CUSTOMER");

        var named = caller.post(
                "/api/v1/auth/password-change",
                Map.of(
                        "accountId",
                        other.toString(),
                        "currentPassword",
                        TestAccounts.PASSWORD,
                        "newPassword",
                        "a wheel and two bags of clay"));
        var own = caller.post(
                "/api/v1/auth/password-change?accountId=" + other,
                Map.of("currentPassword", TestAccounts.PASSWORD, "newPassword", "a wheel and two bags of clay"));

        assertThat(named.status()).isEqualTo(400);
        assertThat(own.status()).as(own.body()).isEqualTo(204);
        assertThat(hashOf(other)).isEqualTo(before);
    }

    private void anothersAddressCantBeChanged() {
        var other = stranger();

        var answer = signedIn("CUSTOMER")
                .namingAccount(other)
                .post("/api/v1/me/email-change", Map.of("newEmail", "mallory@example.com"));

        assertThat(answer.status()).isEqualTo(409);
        assertThat(tx.<Long>execute(status -> jdbc.sql(
                                "select count(*) from email_outbox where recipient_email = 'mallory@example.com'")
                        .query(Long.class)
                        .single()))
                .isZero();
    }

    private void anUnheldTokenChangesNoAddress() {
        var answer = signedIn("CUSTOMER").post("/api/v1/auth/email-confirmations", Map.of("token", "B".repeat(43)));

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-invalid");
    }

    private String hashOf(UUID account) {
        return tx.execute(status -> jdbc.sql("select coalesce(password_hash, 'none') from accounts where id = :id")
                .param("id", account)
                .query(String.class)
                .single());
    }

    private void theProfileIsTheCallersOwn() {
        var other = stranger();

        var answer = signedIn("CUSTOMER").get("/api/v1/me/profile?accountId=" + other);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("id").asString()).isNotEqualTo(other.toString());
    }

    private void anothersProfileCantBeChanged() {
        var other = stranger();

        var answer = signedIn("CUSTOMER")
                .namingAccount(other)
                .exchange("PUT", "/api/v1/me/profile", Map.of("name", "Mallory"), Map.of("If-Match", "\"0\""));

        assertThat(answer.status()).isEqualTo(409);
        assertThat(nameOf(other)).isEqualTo("Eve Novak");
    }

    private void theExportIsTheCallersOwn() {
        var other = stranger();

        var answer = signedIn("CUSTOMER").get("/api/v1/me/data-export?accountId=" + other);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.body()).doesNotContain(other.toString(), "Eve Novak");
    }

    private void anothersAccountCantBeClosed() {
        var other = stranger();

        var answer = signedIn("CUSTOMER")
                .namingAccount(other)
                .post("/api/v1/me/closure", Map.of("password", TestAccounts.PASSWORD));

        assertThat(answer.status()).isEqualTo(409);
        assertThat(nameOf(other)).isEqualTo("Eve Novak");
    }

    private String nameOf(UUID account) {
        return tx.execute(status -> jdbc.sql("select name from accounts where id = :id")
                .param("id", account)
                .query(String.class)
                .single());
    }

    private UUID stranger() {
        return accounts.customer(TestAccounts.uniqueEmail("eve"), "Eve Novak", true);
    }

    private void everyStaffMemberSeesEveryWaitlist() {
        var classId = someoneElsesClass();

        var answer = signedIn("TEACHER").get("/api/v1/staff/classes/" + classId + "/waitlist");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("content").size()).isEqualTo(2);
    }

    private void everyStaffMemberMarksAnyConfirmedBooking() {
        var classId = someoneElsesClass();
        classes.book(classId, 1);
        tx.executeWithoutResult(
                status -> jdbc.sql("update classes set start_at = now() - interval '1 hour' where id = :id")
                        .param("id", classId)
                        .update());

        var answer = signedIn("TEACHER")
                .exchange(
                        "PUT",
                        "/api/v1/staff/bookings/" + bookingOn(classId) + "/attendance",
                        Map.of("value", "ATTENDED"),
                        Map.of());

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
    }

    private void theSearchFindsNoStaffAndNoUnconfirmed() {
        accounts.active(TestAccounts.uniqueEmail("zyxw"), "Zyxw Staff", Role.TEACHER);
        accounts.customer(TestAccounts.uniqueEmail("zyxw"), "Zyxw Unconfirmed", false);

        var answer = signedIn("TEACHER").get("/api/v1/staff/customers?q=zyxw");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("content").size()).isZero();
    }

    private void staffBookOnlyActiveCustomers() {
        assertNotActive("bookings", someoneElsesClass());
    }

    private void staffWaitlistOnlyActiveCustomers() {
        var classId = classes.scheduled(
                accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER),
                SECRET_TITLE,
                "2099-01-16T10:00",
                1);
        classes.book(classId, 1);
        assertNotActive("waitlist-entries", classId);
    }

    private void assertNotActive(String resource, UUID classId) {
        var other = accounts.active(TestAccounts.uniqueEmail("staff"), "Mira Chen", Role.TEACHER);

        var answer = signedIn("TEACHER")
                .post("/api/v1/staff/classes/" + classId + "/" + resource, Map.of("customerId", other.toString()));

        assertThat(answer.status()).as(answer.body()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/customer-not-active");
    }

    private void signOutEndsOnlyTheCallersSession() {
        var leaving = signedIn("TEACHER");
        var staying = signedIn("TEACHER");

        assertThat(leaving.exchange("POST", "/api/v1/auth/logout", null).status())
                .isEqualTo(204);

        assertThat(staying.get("/api/v1/auth/me").status()).isEqualTo(200);
    }

    private void currentUserIsTheCallersOwn() {
        var email = TestAccounts.uniqueEmail("own");
        var id = accounts.active(email, "Mira Chen", Role.TEACHER);
        var mine = new ApiSession(client);
        mine.login(email, TestAccounts.PASSWORD);
        signedIn("ADMIN");

        var answer = mine.get("/api/v1/auth/me?accountId=" + UUID.randomUUID());

        assertThat(answer.json().get("id").asString()).isEqualTo(id.toString());
    }

    private void anUnheldTokenTellsNothing() {
        var answer = signedIn(VISITOR).post("/api/v1/auth/link-checks", Map.of("token", "A".repeat(43)));

        assertThat(answer.json().get("state").asString()).isEqualTo("INVALID");
        assertThat(answer.body()).doesNotContain("SET_PASSWORD");
    }

    private void anUnheldTokenSetsNothing() {
        var answer = signedIn(VISITOR)
                .post("/api/v1/auth/password-sets", Map.of("token", "A".repeat(43), "newPassword", "kiln-glaze-22xq"));

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/link-invalid");
    }

    private void resendReachesOnlyTheTokensAccount() {
        var other = TestAccounts.uniqueEmail("other");
        accounts.customer(other, "Uma Lee", false);
        var mine = TestAccounts.uniqueEmail("mine");
        var visitor = signedIn(VISITOR);
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", mine, "adultConfirmed", true));
        var token = tx.execute(
                status -> jdbc.sql("select payload ->> 'link' from email_outbox where recipient_email = :email")
                        .param("email", mine)
                        .query(String.class)
                        .single()
                        .split("#token=")[1]);

        assertThat(visitor.post("/api/v1/auth/email-confirmations/resend?accountId=" + other, Map.of("token", token))
                        .status())
                .isEqualTo(202);
        assertThat(visitor.post("/api/v1/auth/email-confirmations/resend", Map.of("token", "A".repeat(43)))
                        .status())
                .isEqualTo(202);

        assertThat(mailsTo(mine)).isEqualTo(2);
        assertThat(mailsTo(other)).isZero();
    }

    @Test
    @DisplayName("FR-15 an Unconfirmed customer gets no session, so can reach nothing a customer can")
    void anUnconfirmedCustomerGetsNoSession() {
        var email = TestAccounts.uniqueEmail("eve");
        accounts.customer(email, "Eve Novak", false);
        var session = new ApiSession(client);

        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(401);
        assertThat(session.get("/api/v1/auth/me").status()).isEqualTo(401);
    }

    private long mailsTo(String email) {
        return tx.execute(status -> jdbc.sql("select count(*) from email_outbox where recipient_email = :email")
                .param("email", email)
                .query(Long.class)
                .single());
    }

    private void customersAreNeverListed() {
        var id = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);
        var admin = signedIn("ADMIN");

        var answer = admin.get("/api/v1/admin/staff-accounts?size=100");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.body()).doesNotContain(id.toString());
    }

    private void aCustomerIdIsNotFound() {
        var id = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);

        assertThat(signedIn("ADMIN").get("/api/v1/admin/staff-accounts/" + id).status())
                .isEqualTo(404);
    }

    private void aCustomersRoleCantBeChanged() {
        var id = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);

        var answer = signedIn("ADMIN")
                .exchange(
                        "PUT",
                        "/api/v1/admin/staff-accounts/" + id + "/role",
                        Map.of("role", "ADMIN"),
                        Map.of("If-Match", "\"0\""));

        assertThat(answer.status()).isEqualTo(404);
    }

    private void deactivationReachesNoCustomerAndNeverTheCaller() {
        var customer = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);
        var admin = signedIn("ADMIN");
        var own = admin.get("/api/v1/auth/me").json().get("id").asString();

        assertThat(admin.exchange("POST", "/api/v1/admin/staff-accounts/" + customer + "/deactivate", null)
                        .status())
                .isEqualTo(404);
        var self = admin.exchange("POST", "/api/v1/admin/staff-accounts/" + own + "/deactivate", null);
        assertThat(self.status()).isEqualTo(422);
        assertThat(self.json().get("type").asString()).endsWith("/self-deactivation");
        assertThat(accounts.statusOf(customer)).isEqualTo("ACTIVE");
    }

    private void aBookingIsAlwaysTheCallersOwn() {
        var classId = someoneElsesClass();
        var ben = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        var ana = signedIn("CUSTOMER");

        var naming = ana.post(
                "/api/v1/me/bookings?customerId=" + ben,
                Map.of("classId", classId.toString(), "customerId", ben.toString()));
        var own = ana.post("/api/v1/me/bookings?customerId=" + ben, Map.of("classId", classId.toString()));

        assertThat(naming.status()).isEqualTo(400);
        assertThat(own.status()).as(own.body()).isEqualTo(201);
        var me = ana.get("/api/v1/auth/me").json().get("id").asString();
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from bookings where customer_id = :id")
                        .param("id", ben)
                        .query(Long.class)
                        .single()))
                .isZero();
        assertThat(tx.<String>execute(
                        status -> jdbc.sql("select customer_id::text from bookings where id = cast(:id as uuid)")
                                .param("id", own.json().get("id").asString())
                                .query(String.class)
                                .single()))
                .isEqualTo(me);
    }

    private void theClassStateIsTheCallersOwn() {
        var classId = someoneElsesClass();
        var ben = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        var booking = tx.execute(status -> classes.booking(classId, ben));

        var answer = signedIn("CUSTOMER").get("/api/v1/me/class-states/" + classId + "?customerId=" + ben);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.json().get("booking").isNull()).isTrue();
        assertThat(answer.body()).doesNotContain(booking.toString()).doesNotContain(ben.toString());
    }

    /** Full, so that it can be waited for. */
    private UUID someoneElsesFullClass() {
        var owner = accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var id = classes.scheduled(owner, SECRET_TITLE, "2099-01-16T10:00", 1);
        classes.book(id, 1);
        return id;
    }

    private void aJoinIsAlwaysTheCallersOwn() {
        var classId = someoneElsesFullClass();
        var ben = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        var ana = signedIn("CUSTOMER");

        var naming = ana.post(
                "/api/v1/me/waitlist-entries", Map.of("classId", classId.toString(), "customerId", ben.toString()));
        var own = ana.post("/api/v1/me/waitlist-entries?customerId=" + ben, Map.of("classId", classId.toString()));

        assertThat(naming.status()).isEqualTo(400);
        assertThat(own.status()).as(own.body()).isEqualTo(201);
        var me = ana.get("/api/v1/auth/me").json().get("id").asString();
        assertThat(tx.<List<String>>execute(
                        status -> jdbc.sql("select customer_id::text from waitlist_entries where class_id = :id")
                                .param("id", classId)
                                .query(String.class)
                                .list()))
                .containsExactly(me);
    }

    private void anotherCustomersEntryIsNotFound() {
        var classId = someoneElsesFullClass();
        var ben = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        var entry = tx.execute(status -> classes.entry(classId, ben));

        var answer = signedIn("CUSTOMER").get("/api/v1/me/waitlist-entries/" + entry);

        assertThat(answer.status()).isEqualTo(404);
        assertThat(answer.body()).doesNotContain(SECRET_TITLE).doesNotContain(ben.toString());
    }

    private void anotherCustomersEntryCantBeLeft() {
        var classId = someoneElsesFullClass();
        var ben = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        var entry = tx.execute(status -> classes.entry(classId, ben));

        var answer = signedIn("CUSTOMER").exchange("POST", "/api/v1/me/waitlist-entries/" + entry + "/leave", null);

        assertThat(answer.status()).isEqualTo(404);
        assertThat(tx.<String>execute(status -> jdbc.sql("select status from waitlist_entries where id = :id")
                        .param("id", entry)
                        .query(String.class)
                        .single()))
                .isEqualTo("WAITING");
    }

    private UUID someoneElsesClass() {
        var owner = accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        return rosterClass(owner);
    }

    private void everyStaffMemberSeesEveryClassAndNoNames() {
        var id = someoneElsesClass();
        var customer = accounts.customer(TestAccounts.uniqueEmail("ana"), "Ana Ruiz", true);

        var answer = signedIn("TEACHER").get("/api/v1/staff/classes?period=UPCOMING&size=100");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.body())
                .contains(id.toString())
                .doesNotContain("Ana Ruiz")
                .doesNotContain(customer.toString());
    }

    private void anotherTeachersClassCanBeRead() {
        var id = someoneElsesClass();

        assertThat(signedIn("TEACHER").get("/api/v1/staff/classes/" + id).status())
                .isEqualTo(200);
        assertThat(signedIn("TEACHER")
                        .get("/api/v1/staff/classes/" + UUID.randomUUID())
                        .status())
                .isEqualTo(404);
    }

    private void anotherTeachersClassCanBeEdited() {
        var id = someoneElsesClass();
        var teacher = accounts.active(TestAccounts.uniqueEmail("new"), "Sam Lee", Role.TEACHER);

        var answer = signedIn("TEACHER")
                .exchange("PUT", "/api/v1/staff/classes/" + id, classInput(teacher), Map.of("If-Match", "\"0\""));

        // Time and capacity stay, so the bookings don't stand in the way.
        assertThat(answer.status()).isEqualTo(200);
        assertThat(titleOf(id)).isEqualTo("Taken over");
    }

    private void anotherTeachersClassCanBeDeleted() {
        // Nobody has booked it: a class with history can't be deleted by anyone (FR-66).
        var owner = accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var id = classes.scheduled(owner, SECRET_TITLE, "2099-01-16T10:00", 8);

        assertThat(signedIn("TEACHER")
                        .exchange("DELETE", "/api/v1/staff/classes/" + id, null)
                        .status())
                .isEqualTo(204);
    }

    /** Another customer's Confirmed booking on a future class. */
    private UUID someonesBooking() {
        var teacher = accounts.active(TestAccounts.uniqueEmail("teacher"), "Jo Park", Role.TEACHER);
        var classId = classes.scheduled(teacher, SECRET_TITLE, "2099-01-16T10:00", 8);
        var owner = accounts.customer(TestAccounts.uniqueEmail("ben"), "Ben Okafor", true);
        return tx.execute(status -> classes.booking(classId, owner));
    }

    private String statusOfBooking(UUID id) {
        return tx.execute(status -> jdbc.sql("select status from bookings where id = :id")
                .param("id", id)
                .query(String.class)
                .single());
    }

    private void myBookingsAreOnlyMine() {
        var his = someonesBooking();

        var answer = signedIn("CUSTOMER").get("/api/v1/me/booking-items?scope=UPCOMING");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.body()).doesNotContain(his.toString()).doesNotContain(SECRET_TITLE);
    }

    private void anothersBookingIsNotFound() {
        var his = someonesBooking();

        var answer = signedIn("CUSTOMER").get("/api/v1/me/bookings/" + his);

        assertThat(answer.status()).isEqualTo(404);
        assertThat(answer.body()).doesNotContain(SECRET_TITLE);
    }

    private void anothersBookingCantBeCancelled() {
        var his = someonesBooking();

        var answer = signedIn("CUSTOMER").exchange("POST", "/api/v1/me/bookings/" + his + "/cancel", null);

        assertThat(answer.status()).isEqualTo(404);
        assertThat(answer.body()).doesNotContain(SECRET_TITLE);
        assertThat(statusOfBooking(his)).isEqualTo("CONFIRMED");
    }

    private void everyStaffMemberSeesEveryRoster() {
        var his = someonesBooking();
        var classId = tx.execute(status -> jdbc.sql("select class_id from bookings where id = :id")
                .param("id", his)
                .query(UUID.class)
                .single());

        var answer = signedIn("TEACHER").get("/api/v1/staff/classes/" + classId + "/roster");

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.body()).contains("Ben Okafor");
    }

    private void everyStaffMemberCancelsAnyBooking() {
        var his = someonesBooking();

        var answer = signedIn("TEACHER").exchange("POST", "/api/v1/staff/bookings/" + his + "/cancel", null);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(statusOfBooking(his)).isEqualTo("CANCELLED_BY_STAFF");
    }

    private void everyStaffMemberCancelsAnyClass() {
        var owner = accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var id = classes.scheduled(owner, SECRET_TITLE, "2099-01-16T10:00", 8);

        var answer = signedIn("TEACHER").exchange("POST", "/api/v1/staff/classes/" + id + "/cancel", null);

        assertThat(answer.status()).isEqualTo(200);
    }
}
