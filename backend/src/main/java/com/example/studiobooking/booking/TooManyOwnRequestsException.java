package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ProblemException;
import org.springframework.http.HttpStatus;

/** 429 {@code rate-limited}: the customer's own limit on bookings or waitlist joins (NFR-12, AC-18.10, AC-26.10). */
class TooManyOwnRequestsException extends ProblemException {

    private final long retryAfterSeconds;

    private TooManyOwnRequestsException(String detail, long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, "rate-limited", detail);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    static TooManyOwnRequestsException booking(long retryAfterSeconds, String studioPhone) {
        return new TooManyOwnRequestsException(
                "You’ve booked very often in a short time, so your seat wasn’t booked. Try again later, or call "
                        + studioPhone + ".",
                retryAfterSeconds);
    }

    static TooManyOwnRequestsException joining(long retryAfterSeconds, String studioPhone) {
        return new TooManyOwnRequestsException(
                "You’ve joined waitlists very often in a short time, so you’re not on this one. Try again later, or call "
                        + studioPhone + ".",
                retryAfterSeconds);
    }

    @Override
    public Long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
