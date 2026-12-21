package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.dto.StaffRole;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Contract schema InviteStaffRequest. There is no password and no status: an invited account has neither (FR-74).
 * The name is shown in emails and lists, so control characters are refused.
 */
record InviteStaffRequest(
        @NotBlank(message = "Enter a name")
        @Size(max = 100, message = "Name must be 100 characters or fewer")
        @Pattern(regexp = "^[^\\p{Cntrl}]*$", message = "Name can't contain control characters")
        String name,

        @NotBlank(message = "Enter an email address like name@example.com")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        @Email(message = "Enter an email address like name@example.com")
        String email,

        @NotNull(message = "Choose a role") StaffRole role) {

    @Override
    public String toString() {
        return "InviteStaffRequest[role=" + role + "]";
    }
}
