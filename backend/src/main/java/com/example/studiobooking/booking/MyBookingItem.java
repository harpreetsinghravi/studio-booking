package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassRef;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema MyBookingItem: one line of My bookings. {@code sortAt} is the class start. */
public record MyBookingItem(
        MyItemKind kind,
        UUID id,
        ClassRef classInfo,
        Instant sortAt,
        @Nullable MyBooking booking,
        @Nullable MyWaitlistEntry waitlistEntry) {}
