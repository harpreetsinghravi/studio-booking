package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.CustomerSignUps;
import com.example.studiobooking.accounts.EmailConfirmations;
import com.example.studiobooking.common.security.SecurityLog;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import org.springframework.stereotype.Service;

/**
 * The per-IP limits in front of sign-up and resend (ADR-007, NFR-12): both can send email to an address the caller
 * merely names. The limit per address is applied further in, once the address is judged (ConfirmationEmailLimit).
 */
@Service
class CustomerRegistration {

    private final CustomerSignUps signUps;
    private final EmailConfirmations confirmations;
    private final AbuseLimiter limiter;
    private final Clock clock;

    CustomerRegistration(CustomerSignUps signUps, EmailConfirmations confirmations, AbuseLimiter limiter, Clock clock) {
        this.signUps = signUps;
        this.confirmations = confirmations;
        this.limiter = limiter;
        this.clock = clock;
    }

    /** The answer is the same for a new, a repeated and an over-the-limit sign-up. */
    SignUpResponse signUp(SignUpRequest request, String clientIp) {
        requireRoom(AbuseLimiter.IpAction.SIGN_UP, clientIp);
        signUps.signUp(request.name(), request.email(), request.phone())
                .ifPresent(accountId -> SecurityLog.success("sign-up", accountId));
        return new SignUpResponse(AccountStatus.UNCONFIRMED);
    }

    /** Answers the same whatever it did. */
    void resend(String token, String clientIp) {
        requireRoom(AbuseLimiter.IpAction.RESEND_CONFIRMATION, clientIp);
        confirmations.resend(token);
    }

    private void requireRoom(AbuseLimiter.IpAction action, String clientIp) {
        limiter.acquireIp(action, clientIp).ifPresent(retryAt -> {
            SecurityLog.overLimit(action.name().toLowerCase(Locale.ROOT).replace('_', '-'));
            throw new RateLimitedException(secondsUntil(retryAt));
        });
    }

    private long secondsUntil(Instant instant) {
        var remaining = Duration.between(clock.instant(), instant);
        return Math.max(1, (remaining.toMillis() + 999) / 1000);
    }
}
