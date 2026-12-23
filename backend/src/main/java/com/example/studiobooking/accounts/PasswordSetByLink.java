package com.example.studiobooking.accounts;

/**
 * A password was set through an emailed link (reset or staff set-password). Published inside the transaction: act on
 * it only after commit, so a change that is rolled back changes nothing elsewhere (FR-17).
 */
public record PasswordSetByLink(String email) {

    /** Events get logged: never the address (NFR-16). */
    @Override
    public String toString() {
        return "PasswordSetByLink[]";
    }
}
