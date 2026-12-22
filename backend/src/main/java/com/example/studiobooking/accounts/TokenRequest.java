package com.example.studiobooking.accounts;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Contract schema TokenRequest. The token is a secret: it is never printed. */
record TokenRequest(
        @NotNull(message = "The link is missing its token")
        @Size(min = 43, max = 64, message = "The link is not valid")
        @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "The link is not valid")
        String token) {

    @Override
    public String toString() {
        return "TokenRequest[token=***]";
    }
}
