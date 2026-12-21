package com.example.studiobooking.auth;

import com.example.studiobooking.common.error.ProblemException;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** 423 {@code sign-in-locked}: five failures for one address within 15 minutes (FR-17, AC-02.3). */
class SignInLockedException extends ProblemException {

    private final Instant retryAt;
    private final long retryAfterSeconds;

    SignInLockedException(Instant retryAt, long retryAfterSeconds) {
        super(HttpStatus.LOCKED, "sign-in-locked", "Too many failed attempts. Try again later.");
        this.retryAt = retryAt;
        this.retryAfterSeconds = retryAfterSeconds;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("retryAt", retryAt.toString());
    }

    @Override
    public Long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
