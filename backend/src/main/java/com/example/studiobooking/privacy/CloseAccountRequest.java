package com.example.studiobooking.privacy;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

/** Contract schema CloseAccountRequest. The password is never printed. */
record CloseAccountRequest(
        @NotEmpty(message = "Enter your password to confirm")
        @Size(max = 128, message = "Password must be 128 characters or fewer")
        String password) {

    @Override
    public String toString() {
        return "CloseAccountRequest[password=***]";
    }
}
