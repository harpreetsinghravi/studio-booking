package com.example.studiobooking.auth;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.AccountCredentials;
import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.dto.SessionAccount;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice: sign-in, sign-out and current user, with the sign-in service mocked. */
@WebMvcTest(AuthController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class AuthControllerTest {

    private static final String LOGIN = "/api/v1/auth/login";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    SignInService signIn;

    @MockitoBean
    AccountCredentials credentials;

    @MockitoBean
    SessionAuthenticationStrategy sessionStrategy;

    private final UUID id = UUID.randomUUID();

    private SessionAccount mira() {
        return new SessionAccount(id, "Mira Chen", "mira@example.com", Role.TEACHER, AccountStatus.ACTIVE, 0);
    }

    @Test
    @DisplayName("FR-15 a good sign-in answers 200 with the current user and no password material")
    void should_signIn() throws Exception {
        var principal = new AppUserPrincipal(id, Role.TEACHER.authorityNames(), 0, Instant.now());
        when(signIn.signIn(anyString(), anyString(), anyString()))
                .thenReturn(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        when(credentials.findSessionAccount(id)).thenReturn(Optional.of(mira()));

        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\",\"password\":\"x\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.name").value("Mira Chen"))
                .andExpect(jsonPath("$.role").value("TEACHER"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist());
    }

    @Test
    @DisplayName("AC-02.2 wrong credentials answer 401 invalid-credentials with 'Email or password is incorrect.'")
    void should_refuseWrongCredentials() throws Exception {
        when(signIn.signIn(anyString(), anyString(), anyString())).thenThrow(new BadCredentialsException("no"));

        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/invalid-credentials"))
                .andExpect(jsonPath("$.detail").value("Email or password is incorrect."));
    }

    @Test
    @DisplayName("AC-02.3 a locked address answers 423 sign-in-locked with retryAt and Retry-After")
    void should_answer423WithTheRetryTime() throws Exception {
        var retryAt = Instant.parse("2027-01-12T09:19:00Z");
        when(signIn.signIn(anyString(), anyString(), anyString())).thenThrow(new SignInLockedException(retryAt, 900));

        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\",\"password\":\"right\"}"))
                .andExpect(status().isLocked())
                .andExpect(header().string("Retry-After", "900"))
                .andExpect(jsonPath("$.type").value("https://example.com/problems/sign-in-locked"))
                .andExpect(jsonPath("$.retryAt").value("2027-01-12T09:19:00Z"));
    }

    @Test
    @DisplayName("NFR-12 an address over its limit answers 429 rate-limited with Retry-After")
    void should_answer429() throws Exception {
        when(signIn.signIn(anyString(), anyString(), anyString())).thenThrow(new RateLimitedException(120));

        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\",\"password\":\"x\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "120"))
                .andExpect(jsonPath("$.type").value("https://example.com/problems/rate-limited"));
    }

    @Test
    @DisplayName("FR-16 missing email or password answers 400 with a message per field and no sign-in attempt")
    void should_validateTheBody() throws Exception {
        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"\",\"password\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[?(@.field=='email')].message").value("Enter your email address"))
                .andExpect(jsonPath("$.errors[?(@.field=='password')].message").value("Enter your password"));
        mvc.perform(post(LOGIN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"a@example.com\",\"password\":\"x\",\"role\":\"ADMIN\"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(signIn);
    }

    @Test
    @DisplayName("T-2 sign-in without a CSRF token is refused (login CSRF)")
    void should_requireCsrfToken() throws Exception {
        mvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\",\"password\":\"x\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        verifyNoInteractions(signIn);
    }

    @Test
    @DisplayName("AC-02.4 FR-18 signing out answers 204 and needs a signed-in caller with a CSRF token")
    void should_signOut() throws Exception {
        mvc.perform(post("/api/v1/auth/logout").with(TestPrincipals.teacher()).with(csrf()))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/v1/auth/logout").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/logout").with(TestPrincipals.teacher())).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("FR-15 the current user is the caller's own account; anonymous callers get 401")
    void should_returnTheCurrentUser() throws Exception {
        var caller = TestPrincipals.as(id, Role.TEACHER);
        when(credentials.findSessionAccount(id)).thenReturn(Optional.of(mira()));

        mvc.perform(get("/api/v1/auth/me").with(caller))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("mira@example.com"))
                .andExpect(jsonPath("$.role").value("TEACHER"));
        mvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/unauthenticated"));
    }

    @Test
    @DisplayName("FR-77 a session whose account is gone gets 401 session-ended")
    void should_answerSessionEnded() throws Exception {
        var caller = TestPrincipals.as(id, Role.TEACHER);
        when(credentials.findSessionAccount(id)).thenReturn(Optional.empty());

        mvc.perform(get("/api/v1/auth/me").with(caller))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/session-ended"));
    }
}
