package com.example.studiobooking.common.error;

import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;

/**
 * Base for exceptions that map to an RFC 9457 problem. {@code type} is a stable slug documented in the contract
 * and resolved against {@code app.problems.base-uri}; {@code detail} is safe to show to users. Subclasses may add
 * contract extension members (for example {@code retryAt}) and a {@code Retry-After} header.
 */
public abstract class ProblemException extends RuntimeException {

    private final HttpStatus status;
    private final String type;

    protected ProblemException(HttpStatus status, String type, String detail) {
        super(detail);
        this.status = status;
        this.type = type;
    }

    public HttpStatus status() {
        return status;
    }

    public String type() {
        return type;
    }

    /** Extra problem members from the contract, such as {@code retryAt}. */
    public Map<String, Object> extensions() {
        return Map.of();
    }

    /** Seconds for the {@code Retry-After} header, or null for none. */
    public @Nullable Long retryAfterSeconds() {
        return null;
    }
}
