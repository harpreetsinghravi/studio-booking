package com.example.studiobooking.booking;

import jakarta.validation.constraints.NotNull;
import org.jspecify.annotations.Nullable;

/** Contract schema AttendanceRequest. */
record AttendanceRequest(
        @NotNull(message = "Choose Attended or No-show") @Nullable
        AttendanceValue value) {}
