package com.example.studiobooking.accounts;

/** What start-up did about the configured first admin (FR-73, ADR-004 §4). */
public enum FirstAdminResult {
    /** A new Invited admin was created and sent a link. */
    INVITED,
    /** The address was already an Invited admin; a fresh link was sent and the old one superseded. */
    LINK_REISSUED,
    /** The address belongs to a customer or to other staff. Nothing was changed (threat S-4). */
    REFUSED
}
