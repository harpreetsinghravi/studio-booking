package com.example.studiobooking.accounts;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Contract schema SetPasswordRequest. The 15 to 64 character rule is checked by {@link PasswordPolicy}, which counts
 * code points rather than UTF-16 units, so it is documented here but not repeated as a {@code @Size}.
 */
record SetPasswordRequest(
        @NotNull(message = "The link is missing its token")
        @Size(min = 43, max = 64, message = "The link is not valid")
        @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "The link is not valid")
        String token,

        @NotNull(message = "Enter a new password") @Schema(minLength = 15, maxLength = 64)
        String newPassword) {

    @Override
    public String toString() {
        return "SetPasswordRequest[token=***, newPassword=***]";
    }
}
