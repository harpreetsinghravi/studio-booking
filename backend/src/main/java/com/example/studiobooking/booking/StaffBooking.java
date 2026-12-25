package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerContact;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema StaffBooking: a customer's booking as staff see it after acting on it. */
public record StaffBooking(
        UUID id,
        UUID classId,
        @Nullable CustomerContact customer,
        BookingStatus status,
        BookingSource source,
        Instant bookedAt,
        Instant cancelBy,
        @Nullable Instant cancelledAt) {}
