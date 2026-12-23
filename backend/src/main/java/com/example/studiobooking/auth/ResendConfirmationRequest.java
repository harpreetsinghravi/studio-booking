package com.example.studiobooking.auth;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

/** Contract schema ResendConfirmationRequest. The token is a secret: it is never printed. */
record ResendConfirmationRequest(
        @Size(min = 43, max = 64, message = "The link is not valid")
        @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "The link is not valid")
        @Nullable
        String token) {

    @Override
    public String toString() {
        return "ResendConfirmationRequest[token=***]";
    }
}
