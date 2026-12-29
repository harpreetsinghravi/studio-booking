package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.dto.SessionAccount;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.SessionEnded;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * Re-reads the signed-in account on every authenticated request (ADR-004 §5):
 * <ul>
 *   <li>the account is gone or not Active, its session epoch changed (password reset, deactivation,
 *       closure), or the session is older than 12 hours (NFR-11): the session ends and the caller gets 401
 *       {@code session-ended} where authentication is needed;
 *   <li>otherwise the authorities are rebuilt from the account's current role, so a role change applies from the
 *       next request (FR-79).
 * </ul>
 * Public endpoints see an ended session as an anonymous caller, so sign-in still works after a session ended.
 * Not a bean (so it isn't also registered with the servlet container): SecurityConfig adds it to the chain.
 */
public final class AccountSessionFilter extends OncePerRequestFilter {

    /** Absolute session lifetime, whatever the activity (NFR-11, ASSUMPTION-22). */
    public static final Duration ABSOLUTE_LIMIT = Duration.ofHours(12);

    private final SessionAccounts accounts;
    private final Clock clock;

    private final HandlerExceptionResolver errors;

    public AccountSessionFilter(SessionAccounts accounts, Clock clock, HandlerExceptionResolver errors) {
        this.accounts = accounts;
        this.clock = clock;
        this.errors = errors;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof AppUserPrincipal principal) {
            Optional<SessionAccount> found;
            try {
                found = accounts.find(principal.id());
            } catch (RuntimeException e) {
                // Answered here: left to the container, the error dispatch meets "deny all" and says 403. The
                // session is kept, so the user carries on once the database is back.
                SecurityContextHolder.clearContext();
                errors.resolveException(request, response, null, e);
                return;
            }
            var current = found.filter(account -> stillValid(principal, account));
            if (current.isPresent()) {
                refresh(principal, current.get());
            } else {
                var renewed = found.flatMap(account -> renewedMeanwhile(request, account));
                if (renewed.isPresent()) {
                    refresh(renewed.get(), found.get());
                } else {
                    endSession(request);
                }
            }
        }
        chain.doFilter(request, response);
    }

    private boolean stillValid(AppUserPrincipal principal, SessionAccount account) {
        var age = Duration.between(principal.authenticatedAt(), clock.instant());
        return account.sessionEpoch() == principal.sessionEpoch() && age.compareTo(ABSOLUTE_LIMIT) <= 0;
    }

    /**
     * The session may have been given the new epoch while this request was on its way: a password change in another
     * tab. Then it isn't this request's stale copy that decides, and the session must not be ended.
     */
    private Optional<AppUserPrincipal> renewedMeanwhile(HttpServletRequest request, SessionAccount account) {
        var session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        try {
            var held = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
            var authentication = held instanceof SecurityContext context ? context.getAuthentication() : null;
            if (authentication != null
                    && authentication.getPrincipal() instanceof AppUserPrincipal principal
                    && principal.id().equals(account.id())
                    && stillValid(principal, account)) {
                return Optional.of(principal);
            }
            return Optional.empty();
        } catch (IllegalStateException alreadyEnded) {
            return Optional.empty();
        }
    }

    private static void refresh(AppUserPrincipal principal, SessionAccount account) {
        var rebuilt = new AppUserPrincipal(
                account.id(), account.role().authorityNames(), account.sessionEpoch(), principal.authenticatedAt());
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(rebuilt, null, rebuilt.authorities()));
        SecurityContextHolder.setContext(context);
    }

    private static void endSession(HttpServletRequest request) {
        SecurityContextHolder.clearContext();
        var session = request.getSession(false);
        if (session != null) {
            try {
                session.invalidate();
            } catch (IllegalStateException alreadyEnded) {
                // Another request of the same session got here first; it is over either way.
            }
        }
        request.setAttribute(SessionEnded.REQUEST_ATTRIBUTE, Boolean.TRUE);
    }
}
