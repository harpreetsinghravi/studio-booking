package com.example.studiobooking.auth;

import com.example.studiobooking.common.error.ProblemException;
import org.springframework.http.HttpStatus;

/** 429 {@code rate-limited}: too many sign-in attempts from one address (NFR-12). */
class RateLimitedException extends ProblemException {

    private final long retryAfterSeconds;

    RateLimitedException(long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, "rate-limited", "Too many attempts. Try again in a few minutes.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    @Override
    public Long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
