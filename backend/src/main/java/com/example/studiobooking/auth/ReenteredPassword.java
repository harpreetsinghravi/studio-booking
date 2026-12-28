package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountCredentials;
import com.example.studiobooking.common.error.ProblemException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.privacy.PasswordReentry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * The password asked for again, under the sign-in limits and their counts (ADR-007): a wrong one here and a wrong one
 * at sign-in add up to the same five, and each try counts for the address it came from. All refusals are 422: the
 * contract of closing an account lists neither 423 nor 429.
 */
@Component
class ReenteredPassword implements PasswordReentry {

    private static final String EVENT = "password-reentry";
    private static final String STILL_OPEN = " Your account is still open.";

    /** 422 {@code wrong-password}, {@code sign-in-locked} or {@code rate-limited}. */
    static final class Refused extends ProblemException {

        private final transient Map<String, Object> extensions;
        private final @Nullable Long retryAfterSeconds;

        private Refused(String type, String detail, Map<String, Object> extensions, @Nullable Long retryAfterSeconds) {
            super(HttpStatus.UNPROCESSABLE_CONTENT, type, detail);
            this.extensions = extensions;
            this.retryAfterSeconds = retryAfterSeconds;
        }

        @Override
        public Map<String, Object> extensions() {
            return extensions;
        }

        @Override
        public @Nullable Long retryAfterSeconds() {
            return retryAfterSeconds;
        }
    }

    private final AccountCredentials credentials;
    private final AbuseLimiter limiter;
    private final Clock clock;

    ReenteredPassword(AccountCredentials credentials, AbuseLimiter limiter, Clock clock) {
        this.credentials = credentials;
        this.limiter = limiter;
        this.clock = clock;
    }

    @Override
    public void require(UUID accountId, String password, String clientAddress) {
        limiter.acquireIp(clientAddress).ifPresent(retryAt -> {
            SecurityLog.overLimit(EVENT);
            throw tooMany(secondsUntil(retryAt));
        });
        var email = credentials.emailOfSignedIn(accountId).orElseThrow(SessionEndedException::new);
        switch (limiter.reserve(email)) {
            case AbuseLimiter.Blocked(var until) -> {
                SecurityLog.blocked(EVENT);
                throw new Refused(
                        "sign-in-locked",
                        "Too many wrong passwords." + STILL_OPEN + " Try again later.",
                        Map.of("retryAt", until.toString()),
                        secondsUntil(until));
            }
            case AbuseLimiter.Busy() -> throw tooMany(1);
            case AbuseLimiter.Attempt attempt -> check(attempt, accountId, password);
        }
    }

    private void check(AbuseLimiter.Attempt attempt, UUID accountId, String password) {
        try (attempt) {
            if (!credentials.passwordMatches(accountId, password)) {
                attempt.failed();
                SecurityLog.refused(EVENT);
                throw new Refused("wrong-password", "Your password is incorrect." + STILL_OPEN, Map.of(), null);
            }
            attempt.succeeded();
        }
    }

    private static Refused tooMany(long retryAfterSeconds) {
        return new Refused(
                "rate-limited",
                "Too many attempts." + STILL_OPEN + " Try again in a few minutes.",
                Map.of(),
                retryAfterSeconds);
    }

    private long secondsUntil(Instant instant) {
        var remaining = Duration.between(clock.instant(), instant);
        return Math.max(1, (remaining.toMillis() + 999) / 1000);
    }
}
