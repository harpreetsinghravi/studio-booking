package com.example.studiobooking.auth;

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
 * credentials. Failures are counted for known and unknown addresses alike (FR-16).
 */
@Service
class SignInService {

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
            throw new RateLimitedException(secondsUntil(retryAt));
        });
        limiter.blockedUntil(email).ifPresent(until -> {
            throw new SignInLockedException(until, secondsUntil(until));
        });
        try {
            var authentication = authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(email, password));
            limiter.recordSuccess(email);
            return authentication;
        } catch (BadCredentialsException e) {
            limiter.recordFailure(email);
            throw e;
        }
    }

    private long secondsUntil(Instant instant) {
        var remaining = Duration.between(clock.instant(), instant);
        return Math.max(1, (remaining.toMillis() + 999) / 1000);
    }
}
