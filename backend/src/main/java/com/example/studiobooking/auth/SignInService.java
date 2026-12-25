package com.example.studiobooking.auth;

import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.SecurityLog;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

/**
 * Sign-in with abuse limits (ADR-007), in the order that leaks least: the IP limit, then the per-email block
 * (before the password is looked at, so a correct password during a block is refused too, AC-02.3), then the
 * credentials, with one of the address's five places reserved so parallel guesses can't outrun the count. Failures are counted for known and unknown addresses alike (FR-16).
 */
@Service
class SignInService {

    private static final String SIGN_IN = "sign-in";

    private final AuthenticationManager authenticationManager;
    private final AbuseLimiter limiter;
    private final Clock clock;

    SignInService(AuthenticationManager authenticationManager, AbuseLimiter limiter, Clock clock) {
        this.authenticationManager = authenticationManager;
        this.limiter = limiter;
        this.clock = clock;
    }

    Authentication signIn(String email, String password, String clientIp) {
        limiter.acquireIp(clientIp).ifPresent(retryAt -> {
            SecurityLog.overLimit(SIGN_IN);
            throw new RateLimitedException(secondsUntil(retryAt));
        });
        return switch (limiter.reserve(email)) {
            case AbuseLimiter.Blocked(var until) -> {
                SecurityLog.blocked(SIGN_IN);
                throw new SignInLockedException(until, secondsUntil(until));
            }
            case AbuseLimiter.Busy() -> throw new RateLimitedException(1);
            case AbuseLimiter.Attempt attempt -> check(attempt, email, password);
        };
    }

    /** Every way out of the check gives the reserved place back. */
    private Authentication check(AbuseLimiter.Attempt attempt, String email, String password) {
        try (attempt) {
            try {
                var authentication = authenticationManager.authenticate(
                        UsernamePasswordAuthenticationToken.unauthenticated(email, password));
                attempt.succeeded();
                if (authentication.getPrincipal() instanceof AppUserPrincipal principal) {
                    SecurityLog.success(SIGN_IN, principal.id());
                }
                return authentication;
            } catch (BadCredentialsException e) {
                attempt.failed();
                SecurityLog.refused(SIGN_IN);
                throw e;
            }
        }
    }

    private long secondsUntil(Instant instant) {
        var remaining = Duration.between(clock.instant(), instant);
        return Math.max(1, (remaining.toMillis() + 999) / 1000);
    }
}
