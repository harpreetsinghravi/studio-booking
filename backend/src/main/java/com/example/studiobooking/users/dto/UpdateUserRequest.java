package com.example.studiobooking.users.dto;

import com.example.studiobooking.users.Role;
import com.example.studiobooking.users.UserStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Set;

/** Contract schema UpdateUserRequest. */
public record UpdateUserRequest(
        @NotBlank(message = "Enter a display name")
        @Size(max = 100, message = "Display name must be 100 characters or fewer")
        String displayName,

        @NotEmpty(message = "Select at least one role") Set<@NotNull Role> roles,
        @NotNull(message = "Select a status") UserStatus status) {}
