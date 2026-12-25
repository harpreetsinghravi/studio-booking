package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerContact;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema RosterBooking. {@code customer} is null once anonymised ("Former customer"). */
public record RosterBooking(
        UUID bookingId,
        @Nullable CustomerContact customer,
        Instant bookedAt,
        BookingSource source,
        @Nullable AttendanceValue attendance) {}
