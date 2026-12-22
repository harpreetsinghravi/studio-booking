package com.example.studiobooking.accounts.dto;

import com.example.studiobooking.accounts.AccountStatus;

/** Status values a staff account can have (contract StaffStatus). */
public enum StaffStatus {
    INVITED,
    ACTIVE,
    DEACTIVATED;

    public AccountStatus toAccountStatus() {
        return AccountStatus.valueOf(name());
    }

    public static StaffStatus of(AccountStatus status) {
        return StaffStatus.valueOf(status.name());
    }
}
