package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassRef;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema MyWaitlistEntry. {@code waitlistOpen} is the server's word: Waiting, and before the cut-off at the
 * moment of the answer, so that no page decides it by the device's clock (ADR-003).
 */
public record MyWaitlistEntry(
        UUID id,
        ClassRef classInfo,
        WaitlistStatus status,
        boolean waitlistOpen,
        @Nullable Integer position,
        Instant joinedAt,
        @Nullable Instant endedAt,
        @Nullable UUID promotedBookingId) {}
