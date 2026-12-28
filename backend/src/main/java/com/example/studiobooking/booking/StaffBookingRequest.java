package com.example.studiobooking.booking;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema StaffBookingRequest. */
record StaffBookingRequest(
        @NotNull(message = "Choose a customer") @Nullable UUID customerId) {}
