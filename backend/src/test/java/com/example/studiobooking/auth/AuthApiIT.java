package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.TestcontainersConfiguration;
import com.example.studiobooking.users.Role;
import com.example.studiobooking.users.TestUsers;
import com.example.studiobooking.users.UserStatus;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.client.RestTestClient;

/**
 * Session login over real HTTP (cookies as a browser sees them): CSRF cookie, login, session fixation and CSRF
 * rotation, /me, logout, lockout and correlation ids.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@Import({TestcontainersConfiguration.class, TestUsers.class})
@ActiveProfiles("test")
@Tag("integration")
class AuthApiIT {

    private static final String PASSWORD = "correct horse battery";

    @Autowired
    RestTestClient client;

    @Autowired
    TestUsers testUsers;

    @Test
    void csrfEndpointIssuesAReadableCookie() {
        var result = client.get().uri("/api/v1/auth/csrf").exchange().returnResult();

        assertThat(result.getStatus()).isEqualTo(HttpStatus.NO_CONTENT);
        var cookie = result.getResponseCookies().getFirst("XSRF-TOKEN");
        assertThat(cookie).isNotNull();
        assertThat(cookie.isHttpOnly()).as("Angular must read it").isFalse();
        assertThat(cookie.getSameSite()).isEqualTo("Lax");
        assertThat(cookie.getPath()).isEqualTo("/");
    }

    @Test
    void loginWithoutCsrfTokenIsRejected() {
        client.post()
                .uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("email", "x@example.com", "password", "x"))
                .exchange()
                .expectStatus()
                .isForbidden();
    }

    @Test
    void fullSessionLifecycle() {
        var email = TestUsers.uniqueEmail("ada");
        testUsers.create(email, "Ada Lovelace", PASSWORD, Set.of(Role.USER));
        var csrf = csrfToken();

        var login = client.post()
                .uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .cookie("XSRF-TOKEN", csrf)
                .header("X-XSRF-TOKEN", csrf)
                .body(Map.of("email", email.toUpperCase(), "password", PASSWORD))
                .exchange()
                .expectStatus()
                .isOk()
                .expectBody()
                .jsonPath("$.email")
                .isEqualTo(email)
                .jsonPath("$.roles[0]")
                .isEqualTo("USER")
                .returnResult();

        ResponseCookie session = login.getResponseCookies().getFirst("SESSION");
        assertThat(session).isNotNull();
        assertThat(session.isHttpOnly()).isTrue();
        assertThat(session.isSecure()).isTrue();
        assertThat(session.getSameSite()).isEqualToIgnoringCase("Lax");
        var rotated = login.getResponseCookies().getFirst("XSRF-TOKEN");
        assertThat(rotated).as("CSRF token is replaced on login").isNotNull();
        assertThat(rotated.getValue()).isNotEqualTo(csrf);

        client.get()
                .uri("/api/v1/auth/me")
                .cookie("SESSION", session.getValue())
                .exchange()
                .expectStatus()
                .isOk()
                .expectBody()
                .jsonPath("$.displayName")
                .isEqualTo("Ada Lovelace");

        var newCsrf = csrfToken();
        client.post()
                .uri("/api/v1/auth/logout")
                .cookie("SESSION", session.getValue())
                .cookie("XSRF-TOKEN", newCsrf)
                .header("X-XSRF-TOKEN", newCsrf)
                .exchange()
                .expectStatus()
                .isNoContent();

        client.get()
                .uri("/api/v1/auth/me")
                .cookie("SESSION", session.getValue())
                .exchange()
                .expectStatus()
                .isUnauthorized();
    }

    @Test
    void unauthenticatedCallsGetAProblemWithTheCorrelationId() {
        client.get()
                .uri("/api/v1/auth/me")
                .header("X-Correlation-Id", "test-123")
                .exchange()
                .expectStatus()
                .isUnauthorized()
                .expectHeader()
                .valueEquals("X-Correlation-Id", "test-123")
                .expectHeader()
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .expectBody()
                .jsonPath("$.correlationId")
                .isEqualTo("test-123")
                .jsonPath("$.type")
                .isEqualTo("https://example.com/problems/unauthenticated");
    }

    @Test
    void malformedCorrelationIdsAreReplaced() {
        var result = client.get()
                .uri("/api/v1/auth/me")
                .header("X-Correlation-Id", "bad id <script>" + "x".repeat(80))
                .exchange()
                .returnResult();
        assertThat(result.getResponseHeaders().getFirst("X-Correlation-Id")).matches("[0-9a-f-]{36}");
    }

    @Test
    void wrongPasswordsLockTheAccountAndOnlyTheRightPasswordRevealsIt() {
        var email = TestUsers.uniqueEmail("lock");
        var id = testUsers.create(email, "Locky", PASSWORD, Set.of(Role.USER));

        for (int i = 0; i < 5; i++) {
            assertThat(login(email, "wrong password")).isEqualTo(HttpStatus.UNAUTHORIZED);
        }
        assertThat(testUsers.status(id)).isEqualTo(UserStatus.LOCKED);
        assertThat(login(email, "wrong password")).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(login(email, PASSWORD)).isEqualTo(HttpStatus.LOCKED);
    }

    @Test
    void disabledAccountsCantSignIn() {
        var email = TestUsers.uniqueEmail("off");
        var id = testUsers.create(email, "Off", PASSWORD, Set.of(Role.USER));
        testUsers.setStatus(id, UserStatus.DISABLED);

        assertThat(login(email, PASSWORD)).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void unknownEmailLooksLikeAWrongPassword() {
        var csrf = csrfToken();
        client.post()
                .uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .cookie("XSRF-TOKEN", csrf)
                .header("X-XSRF-TOKEN", csrf)
                .body(Map.of("email", "nobody@example.com", "password", PASSWORD))
                .exchange()
                .expectStatus()
                .isUnauthorized()
                .expectBody()
                .jsonPath("$.detail")
                .isEqualTo("Email or password is incorrect.");
    }

    private HttpStatus login(String email, String password) {
        var csrf = csrfToken();
        var status = client.post()
                .uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .cookie("XSRF-TOKEN", csrf)
                .header("X-XSRF-TOKEN", csrf)
                .body(Map.of("email", email, "password", password))
                .exchange()
                .returnResult()
                .getStatus();
        return HttpStatus.valueOf(status.value());
    }

    private String csrfToken() {
        var cookie = client.get()
                .uri("/api/v1/auth/csrf")
                .exchange()
                .returnResult()
                .getResponseCookies()
                .getFirst("XSRF-TOKEN");
        assertThat(cookie).isNotNull();
        return cookie.getValue();
    }
}
