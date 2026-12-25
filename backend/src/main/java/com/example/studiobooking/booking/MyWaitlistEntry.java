package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassRef;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema MyWaitlistEntry. */
public record MyWaitlistEntry(
        UUID id,
        ClassRef classInfo,
        WaitlistStatus status,
        @Nullable Integer position,
        Instant joinedAt,
        @Nullable Instant endedAt,
        @Nullable UUID promotedBookingId) {}
