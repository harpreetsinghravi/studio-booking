package com.example.studiobooking.booking;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema JoinWaitlistRequest. It has no customer: a customer joins for themselves only (AC-26.8). */
record JoinWaitlistRequest(
        @NotNull(message = "Choose a class") @Schema(requiredMode = Schema.RequiredMode.REQUIRED) @Nullable
        UUID classId) {}
