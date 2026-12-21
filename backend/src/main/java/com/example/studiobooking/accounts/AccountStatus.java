package com.example.studiobooking.accounts;

/** Allowed values depend on the role (ck_accounts_status): customers UNCONFIRMED or ACTIVE; staff the other three. */
public enum AccountStatus {
    UNCONFIRMED,
    ACTIVE,
    INVITED,
    DEACTIVATED
}
