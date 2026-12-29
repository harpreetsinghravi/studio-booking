package com.example.studiobooking.auth;

import com.example.studiobooking.common.validation.NewEmail;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Contract schema EmailChangeRequest. The address is personal data: it is never printed. */
record EmailChangeRequest(
        @NotBlank(message = "Enter an email address like name@example.com")
        @NewEmail
        @Size(max = 254, message = "Email must be 254 characters or fewer")
        @Schema(format = "email")
        String newEmail) {

    @Override
    public String toString() {
        return "EmailChangeRequest[newEmail=***]";
    }
}
