package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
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
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.function.Executable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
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
    private static final String VISITOR = "VISITOR";
    private static final List<String> ACTORS = List.of(VISITOR, "CUSTOMER", "TEACHER", "ADMIN");

    /**
     * Left out on purpose: the contract lists sign-in for visitors only, and a signed-in browser may sign in again
     * (as someone else, or after a session ended). It grants nothing without the other account's password.
     */
    private static final Set<String> NOT_REFUSED = Set.of("login");

    private record Op(String id, String method, String path, Set<String> roles, String ownership) {}

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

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
            if (!implemented.contains(op.method() + " " + op.path()) || NOT_REFUSED.contains(op.id())) {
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

    private void assertRefused(Op op, String actor, UUID staffId) {
        var path = op.path().replace("{staffId}", staffId.toString());
        assertThat(path).as("give this path parameter a value").doesNotContain("{");
        var body =
                "GET".equals(op.method()) ? null : Map.of("name", "Eve", "email", "eve@example.com", "role", "ADMIN");

        var answer = signedIn(actor).exchange(op.method(), path, body);

        var visitor = VISITOR.equals(actor);
        assertThat(answer.status()).isEqualTo(visitor ? 401 : 403);
        assertThat(answer.json().get("type").asString()).endsWith(visitor ? "/unauthenticated" : "/forbidden");
        assertThat(accounts.countByEmail("eve@example.com")).isZero();
    }

    @TestFactory
    @DisplayName("NFR-13 every ownership rule in the contract has a negative test")
    List<DynamicTest> ownershipRulesHold() throws IOException {
        Map<String, Executable> rules = Map.of(
                "logout", this::signOutEndsOnlyTheCallersSession,
                "getCurrentUser", this::currentUserIsTheCallersOwn,
                "checkLink", this::anUnheldTokenTellsNothing,
                "setPasswordWithLink", this::anUnheldTokenSetsNothing,
                "listStaffAccounts", this::customersAreNeverListed,
                "getStaffAccount", this::aCustomerIdIsNotFound,
                "changeStaffRole", this::aCustomersRoleCantBeChanged,
                "deactivateStaff", this::deactivationReachesNoCustomerAndNeverTheCaller);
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
}
