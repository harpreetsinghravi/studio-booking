package com.example.studiobooking.booking;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema CreateBookingRequest. There is no customer field: a booking is always the caller's own, and an
 * unknown property is refused (AC-18.8).
 */
record CreateBookingRequest(
        @NotNull(message = "Choose a class") @Nullable UUID classId) {}
