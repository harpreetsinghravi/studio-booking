package com.example.studiobooking.accounts.dto;

import com.example.studiobooking.accounts.Role;

/** Roles an admin can give to staff (contract StaffRole). */
public enum StaffRole {
    TEACHER,
    ADMIN;

    public Role toRole() {
        return Role.valueOf(name());
    }

    public static StaffRole of(Role role) {
        return StaffRole.valueOf(role.name());
    }
}
