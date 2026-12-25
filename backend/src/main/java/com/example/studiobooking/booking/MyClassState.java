package com.example.studiobooking.booking;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema MyClassState: what the caller holds for one class. */
public record MyClassState(
        UUID classId, @Nullable MyBooking booking, @Nullable MyWaitlistEntry waitlistEntry) {}
