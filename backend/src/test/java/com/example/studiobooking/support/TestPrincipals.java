package com.example.studiobooking.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.dto.SessionAccount;
import com.example.studiobooking.common.security.AppUserPrincipal;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Signs a MockMvc request in as the real principal type (@WithMockUser would give the wrong type). It also records
 * the matching account, so the per-request session filter finds it ({@link #sessionAccount(UUID)}).
 */
public final class TestPrincipals {

    private static final Map<UUID, SessionAccount> ACCOUNTS = new ConcurrentHashMap<>();

    private TestPrincipals() {}

    public static RequestPostProcessor as(UUID id, Role role) {
        var status = AccountStatus.ACTIVE;
        ACCOUNTS.put(id, new SessionAccount(id, "Test user", "user-" + id + "@example.com", role, status, 0));
        var principal = new AppUserPrincipal(id, role.authorityNames(), 0, Instant.now());
        return authentication(
                UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
    }

    /**
     * For full-application MockMvc tests, where the session filter reads the real account: signed in at this moment
     * of the application clock, so a test that moves the clock doesn't run into the 12 h limit.
     */
    public static RequestPostProcessor signedInAt(UUID id, Role role, Instant authenticatedAt) {
        var principal = new AppUserPrincipal(id, role.authorityNames(), 0, authenticatedAt);
        return authentication(
                UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
    }

    public static RequestPostProcessor admin() {
        return as(UUID.randomUUID(), Role.ADMIN);
    }

    public static RequestPostProcessor teacher() {
        return as(UUID.randomUUID(), Role.TEACHER);
    }

    public static RequestPostProcessor customer() {
        return as(UUID.randomUUID(), Role.CUSTOMER);
    }

    /** What the web-slice tests' session lookup answers: the account recorded when the principal was created. */
    public static Optional<SessionAccount> sessionAccount(UUID id) {
        return Optional.ofNullable(ACCOUNTS.get(id));
    }
}
