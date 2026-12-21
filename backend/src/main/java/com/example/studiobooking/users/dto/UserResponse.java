package com.example.studiobooking.users.dto;

import com.example.studiobooking.users.Role;
import com.example.studiobooking.users.UserStatus;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Contract schema User. */
public record UserResponse(
        UUID id,
        String email,
        String displayName,
        List<Role> roles,
        UserStatus status,
        Instant createdAt,
        Instant updatedAt,
        long version) {}
