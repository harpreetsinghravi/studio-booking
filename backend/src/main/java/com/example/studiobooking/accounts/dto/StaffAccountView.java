package com.example.studiobooking.accounts.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema StaffAccount. Email is null once deactivated (FR-77). */
@Schema(name = "StaffAccount")
public record StaffAccountView(
        UUID id,
        String name,
        @Nullable String email,
        StaffRole role,
        StaffStatus status,
        Instant createdAt,
        @Nullable Instant deactivatedAt,
        long version) {

    /** Spring MVC logs response bodies at DEBUG: keep the name and address out of that text (NFR-16). */
    @Override
    public String toString() {
        return "StaffAccount[id=" + id + ", role=" + role + ", status=" + status + "]";
    }
}
