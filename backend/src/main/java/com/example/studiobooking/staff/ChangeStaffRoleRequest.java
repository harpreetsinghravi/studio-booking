package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.dto.StaffRole;
import jakarta.validation.constraints.NotNull;

/** Contract schema ChangeStaffRoleRequest. */
record ChangeStaffRoleRequest(
        @NotNull(message = "Choose a role") StaffRole role) {}
