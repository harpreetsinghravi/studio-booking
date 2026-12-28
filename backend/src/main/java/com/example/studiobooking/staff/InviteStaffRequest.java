package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.common.validation.ComposedText;
import com.example.studiobooking.common.validation.MaxCharacters;
import com.example.studiobooking.common.validation.NewEmail;
import com.example.studiobooking.common.validation.VisibleText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Contract schema InviteStaffRequest. There is no password and no status: an invited account has neither (FR-74).
 * The name is shown in emails and lists, so it must have something to read and may not contain control or
 * text-reordering characters.
 */
record InviteStaffRequest(
        @NotBlank(message = "Enter a name")
        @VisibleText(message = "Enter a name")
        @MaxCharacters(value = 100, message = "Name must be 100 characters or fewer")
        // Controls, line separators, and the bidi embeddings, overrides and isolates that reorder the text around
        // them. The plain direction marks (U+200E, U+200F) and joiners stay allowed: real names carry them.
        @Pattern(
                regexp = "^[^\\p{Cc}\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]*$",
                message = "Name can’t contain control characters")
        @Schema(maxLength = 100)
        String name,

        @NotBlank(message = "Enter an email address like name@example.com")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        @NewEmail
        @Schema(format = "email", maxLength = 254, pattern = NewEmail.PATTERN)
        String email,

        @NotNull(message = "Choose a role") StaffRole role) {

    // Before validation, so that the length is counted on what is stored.
    InviteStaffRequest {
        name = ComposedText.of(name);
    }

    @Override
    public String toString() {
        return "InviteStaffRequest[role=" + role + "]";
    }
}
