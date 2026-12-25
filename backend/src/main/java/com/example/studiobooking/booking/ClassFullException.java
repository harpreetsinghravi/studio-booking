package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ConflictException;
import java.util.Map;

/** 409 {@code class-full} (FR-28), saying whether joining the waitlist is still possible. */
class ClassFullException extends ConflictException {

    private final boolean waitlistOpen;

    ClassFullException(boolean waitlistOpen) {
        super("class-full", "This class has just filled up.");
        this.waitlistOpen = waitlistOpen;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("waitlistOpen", waitlistOpen);
    }
}
