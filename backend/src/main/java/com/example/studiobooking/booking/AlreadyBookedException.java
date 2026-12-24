package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ConflictException;
import java.util.Map;
import java.util.UUID;

/** 409 {@code already-booked} (FR-29), carrying the booking the caller has: a double submit ends here (NFR-05). */
class AlreadyBookedException extends ConflictException {

    private final UUID existingId;

    AlreadyBookedException(UUID existingId) {
        super("already-booked", "You’re already booked for this class.");
        this.existingId = existingId;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("existingId", existingId);
    }
}
