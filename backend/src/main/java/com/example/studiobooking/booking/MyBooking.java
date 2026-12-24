package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassRef;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema MyBooking: one of the caller's own bookings. */
public record MyBooking(
        UUID id,
        ClassRef classInfo,
        BookingStatus status,
        BookingSource source,
        Instant bookedAt,
        Instant cancelBy,
        boolean cancellableOnline,
        @Nullable Instant cancelledAt,
        @Nullable AttendanceValue attendance) {}
