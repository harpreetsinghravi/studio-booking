package com.example.studiobooking.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Contract schema PasswordResetRequest. Only the address's form is checked: nothing depends on the account. */
record PasswordResetRequest(
        @NotBlank(message = "Enter your email address")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        @Pattern(regexp = "^[^\\p{Cntrl}\\p{Cs}]*$", message = "Email address can’t contain control characters")
        @Email(message = "Enter an email address like name@example.com")
        String email) {

    @Override
    public String toString() {
        return "PasswordResetRequest[email=***]";
    }
}
