package com.example.studiobooking.privacy;

import java.util.UUID;

/**
 * The password asked for again before an account is closed (FR-83). Implemented by {@code auth}, so that it counts
 * towards the same limits as signing in and can't be used to guess (NFR-12).
 */
public interface PasswordReentry {

    /** Returns only when the password is the account's; otherwise throws the refusal the caller answers with. */
    void require(UUID accountId, String password, String clientAddress);
}
