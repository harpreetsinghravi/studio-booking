package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * XB-1: only GET /auth/csrf issues the XSRF-TOKEN cookie, so parallel first requests can't hand a browser two
 * tokens. Cookies and the header are set by hand here, to control exactly what each request carries.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class CsrfCookieIT {

    private static final String XSRF = "XSRF-TOKEN";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    private EntityExchangeResult<byte[]> send(
            String method, String uri, Map<String, String> cookies, String header, Object body) {
        var spec = client.method(HttpMethod.valueOf(method)).uri(uri);
        RestTestClient.RequestHeadersSpec<?> request = spec;
        if (body != null) {
            request = spec.contentType(MediaType.APPLICATION_JSON).body(body);
        }
        for (var cookie : cookies.entrySet()) {
            request = request.cookie(cookie.getKey(), cookie.getValue());
        }
        if (header != null) {
            request = request.header("X-XSRF-TOKEN", header);
        }
        return request.exchange().expectBody().returnResult();
    }

    private EntityExchangeResult<byte[]> get(String uri, Map<String, String> cookies) {
        return send("GET", uri, cookies, null, null);
    }

    private static ResponseCookie xsrfOf(EntityExchangeResult<byte[]> result) {
        return result.getResponseCookies().getFirst(XSRF);
    }

    private String freshToken(Map<String, String> cookies) {
        var cookie = xsrfOf(get("/api/v1/auth/csrf", cookies));
        assertThat(cookie).isNotNull();
        assertThat(cookie.getValue()).isNotBlank();
        return cookie.getValue();
    }

    private static String body(EntityExchangeResult<byte[]> result) {
        var bytes = result.getResponseBodyContent();
        return bytes == null ? "" : new String(bytes, StandardCharsets.UTF_8);
    }

    private static void assertRefused(EntityExchangeResult<byte[]> result, String what) {
        assertThat(result.getStatus().value()).as(what).isEqualTo(403);
        assertThat(body(result)).as(what).contains("/csrf-token");
        assertThat(xsrfOf(result)).as(what + ": no cookie").isNull();
    }

    private record Account(String email, Map<String, String> cookies, String token) {}

    /** Signs in by hand and returns the session cookie with the token that was used to do it. */
    private Account signedInAdmin() {
        var email = TestAccounts.uniqueEmail("olu");
        accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        var token = freshToken(Map.of());
        var login = send(
                "POST",
                "/api/v1/auth/login",
                Map.of(XSRF, token),
                token,
                Map.of("email", email, "password", TestAccounts.PASSWORD));
        assertThat(login.getStatus().value()).isEqualTo(200);
        var cleared = xsrfOf(login);
        assertThat(cleared).as("sign-in clears the token").isNotNull();
        assertThat(cleared.getMaxAge().isZero()).isTrue();
        var session = login.getResponseCookies().getFirst("SESSION").getValue();
        return new Account(email, Map.of("SESSION", session), token);
    }

    private static Map<String, String> with(Map<String, String> cookies, String token) {
        var all = new LinkedHashMap<>(cookies);
        all.put(XSRF, token);
        return all;
    }

    @Test
    @DisplayName("NFR-11 ordinary first requests set no XSRF cookie, signed out or signed in")
    void should_issueNoTokenOnOrdinaryRequests() {
        for (var uri : new String[] {"/api/v1/studio", "/api/v1/auth/me", "/actuator/health", "/api/v1/nothing"}) {
            assertThat(xsrfOf(get(uri, Map.of()))).as(uri).isNull();
        }

        var admin = signedInAdmin();
        for (var uri : new String[] {"/api/v1/studio", "/api/v1/auth/me", "/api/v1/admin/staff-accounts"}) {
            var result = get(uri, admin.cookies());
            assertThat(result.getStatus().value()).as(uri).isEqualTo(200);
            assertThat(xsrfOf(result)).as(uri).isNull();
        }
    }

    @Test
    @DisplayName("NFR-11 the CSRF endpoint keeps the token a request already carries")
    void should_keepACarriedToken() {
        var token = freshToken(Map.of());

        var again = get("/api/v1/auth/csrf", Map.of(XSRF, token));

        assertThat(again.getStatus().value()).isEqualTo(204);
        assertThat(xsrfOf(again)).as("unchanged, so nothing is sent").isNull();
        var change = send(
                "POST",
                "/api/v1/auth/password-resets",
                Map.of(XSRF, token),
                token,
                Map.of("email", "nobody@example.com"));
        assertThat(change.getStatus().value()).isEqualTo(202);
        assertThat(xsrfOf(change)).isNull();
    }

    @Test
    @DisplayName("NFR-11 the token changes at sign-in, and the one used to sign in is refused")
    void should_rotateAtSignIn() {
        var admin = signedInAdmin();

        var next = freshToken(admin.cookies());

        assertThat(next).isNotEqualTo(admin.token());
        assertRefused(
                send("POST", "/api/v1/auth/logout", with(admin.cookies(), next), admin.token(), null),
                "old header, new cookie");
        assertRefused(
                send("POST", "/api/v1/auth/logout", admin.cookies(), admin.token(), null), "old header, no cookie");
        assertThat(send("POST", "/api/v1/auth/logout", with(admin.cookies(), next), next, null)
                        .getStatus()
                        .value())
                .isEqualTo(204);
    }

    @Test
    @DisplayName("NFR-11 sign-out clears the token and the next one is different")
    void should_rotateAtSignOut() {
        var admin = signedInAdmin();
        var token = freshToken(admin.cookies());

        var logout = send("POST", "/api/v1/auth/logout", with(admin.cookies(), token), token, null);

        assertThat(logout.getStatus().value()).isEqualTo(204);
        assertThat(xsrfOf(logout).getMaxAge().isZero()).isTrue();
        var next = freshToken(Map.of());
        assertThat(next).isNotEqualTo(token);
        assertRefused(
                send(
                        "POST",
                        "/api/v1/auth/password-resets",
                        Map.of(XSRF, next),
                        token,
                        Map.of("email", "nobody@example.com")),
                "old header, new cookie");
    }

    @Test
    @DisplayName("T-2 every state-changing endpoint refuses a missing or wrong token and issues none")
    void should_refuseEveryChangeWithoutTheToken() {
        var changes = mappings.getHandlerMethods().keySet().stream()
                .flatMap(info -> info.getMethodsCondition().getMethods().stream()
                        .filter(method -> !"GET".equals(method.name()))
                        .flatMap(method -> info.getPatternValues().stream().map(path -> method + " " + path)))
                .collect(Collectors.toSet());
        assertThat(changes).hasSizeGreaterThanOrEqualTo(8);
        var admin = signedInAdmin();
        var token = freshToken(admin.cookies());
        var other = freshToken(Map.of());

        for (var change : changes) {
            var parts = change.split(" ");
            var path = parts[1].replace("{staffId}", UUID.randomUUID().toString())
                    .replace("{classId}", UUID.randomUUID().toString())
                    .replace("{bookingId}", UUID.randomUUID().toString())
                    .replace("{entryId}", UUID.randomUUID().toString());
            for (var cookies : List.of(Map.<String, String>of(), admin.cookies())) {
                assertRefused(send(parts[0], path, cookies, null, null), change + " nothing");
                assertRefused(send(parts[0], path, cookies, token, null), change + " header only");
                assertRefused(send(parts[0], path, with(cookies, token), null, null), change + " cookie only");
                assertRefused(send(parts[0], path, with(cookies, token), other, null), change + " wrong header");
            }
        }
    }
}
