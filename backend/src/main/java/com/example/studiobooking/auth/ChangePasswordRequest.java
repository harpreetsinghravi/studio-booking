package com.example.studiobooking.auth;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * Contract schema ChangePasswordRequest. The rules of a new password are the password policy's, which counts code
 * points, so they are documented here and checked there. Neither value is ever printed.
 */
record ChangePasswordRequest(
        @NotEmpty(message = "Enter your current password")
        @Size(max = 128, message = "Password must be 128 characters or fewer")
        String currentPassword,

        @NotNull(message = "Enter a new password") @Schema(minLength = 15, maxLength = 64)
        String newPassword) {

    @Override
    public String toString() {
        return "ChangePasswordRequest[currentPassword=***, newPassword=***]";
    }
}
