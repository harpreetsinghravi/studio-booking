package com.example.studiobooking.accounts;

/** What an emailed link does (contract LinkPurpose). Lifetimes are elapsed time (ADR-003). */
public enum LinkPurpose {
    CONFIRM_EMAIL,
    RESET_PASSWORD,
    SET_PASSWORD,
    CHANGE_EMAIL
}
