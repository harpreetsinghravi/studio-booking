package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.CustomerSignUps;
import com.example.studiobooking.accounts.EmailConfirmations;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/**
 * The abuse limits in front of sign-up and resend (ADR-007, NFR-12): both can send email to an address the caller
 * merely names, so each is limited per IP address, and resend also per account address.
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

    SignUpResponse signUp(SignUpRequest request, String clientIp) {
        requireRoom(AbuseLimiter.IpAction.SIGN_UP, clientIp);
        var created = signUps.signUp(request.name(), request.email(), request.password(), request.phone());
        SecurityLog.success("sign-up", created.id());
        return new SignUpResponse(created.id(), created.status());
    }

    /**
     * Answers the same whatever it did. The sixth request for an address within an hour sends nothing; one that fails
     * (busy) doesn't count.
     */
    void resend(@Nullable String token, @Nullable UUID signedInAccountId, String clientIp) {
        requireRoom(AbuseLimiter.IpAction.RESEND_CONFIRMATION, clientIp);
        var pending = confirmations.pendingFor(token, signedInAccountId).orElse(null);
        if (pending == null) {
            return;
        }
        var place = limiter.acquireConfirmationRequest(pending.email()).orElse(null);
        if (place == null) {
            return;
        }
        try {
            confirmations.resend(pending.accountId());
        } catch (RuntimeException e) {
            limiter.releaseConfirmationRequest(pending.email(), place);
            throw e;
        }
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
