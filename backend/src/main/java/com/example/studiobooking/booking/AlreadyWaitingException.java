package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ConflictException;
import java.util.Map;
import java.util.UUID;

/** 409 {@code already-waiting} (FR-29), carrying the entry the caller has: a double submit ends here (NFR-05). */
class AlreadyWaitingException extends ConflictException {

    private final UUID existingId;

    AlreadyWaitingException(UUID existingId) {
        super("already-waiting", "You’re already on the waitlist for this class.");
        this.existingId = existingId;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("existingId", existingId);
    }
}
