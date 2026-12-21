package com.example.studiobooking.users.dto;

import com.example.studiobooking.users.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Set;

/** Contract schema CreateUserRequest. Messages are shown to users next to the field. */
public record CreateUserRequest(
        @NotBlank(message = "Enter an email address")
        @Email(message = "Enter an email address in the correct format, like name@example.com")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        String email,

        @NotBlank(message = "Enter a display name")
        @Size(max = 100, message = "Display name must be 100 characters or fewer")
        String displayName,

        @NotEmpty(message = "Select at least one role") Set<@NotNull Role> roles,

        @NotNull(message = "Enter an initial password")
        @Size(min = 12, max = 128, message = "Password must be between 12 and 128 characters")
        String initialPassword) {}
