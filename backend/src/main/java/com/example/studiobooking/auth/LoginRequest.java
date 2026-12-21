package com.example.studiobooking.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Contract schema LoginRequest. Format isn't validated beyond length: a wrong email is just a failed login. */
record LoginRequest(
        @NotBlank(message = "Enter your email address")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        String email,

        @NotBlank(message = "Enter your password")
        @Size(max = 128, message = "Password must be 128 characters or fewer")
        String password) {

    @Override
    public String toString() {
        return "LoginRequest[email=***, password=***]";
    }
}
