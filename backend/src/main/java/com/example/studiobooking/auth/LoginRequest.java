package com.example.studiobooking.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Contract schema LoginRequest. The email's shape is checked loosely (a wrong address is just a failed sign-in) and
 * the password's length only up to 128: nothing here tells a caller which part was wrong (FR-16).
 */
record LoginRequest(
        @NotBlank(message = "Enter your email address")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        @Pattern(regexp = "^[^\\p{Cntrl}\\p{Cs}]*$", message = "Email address can’t contain control characters")
        String email,

        @NotBlank(message = "Enter your password")
        @Size(max = 128, message = "Password must be 128 characters or fewer")
        String password) {

    @Override
    public String toString() {
        return "LoginRequest[email=***, password=***]";
    }
}
