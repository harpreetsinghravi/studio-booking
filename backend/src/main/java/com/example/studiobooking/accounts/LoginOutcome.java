package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.SessionAccount;

/** Result of checking credentials. Exhaustive: callers switch over it without a default branch. */
public sealed interface LoginOutcome {

    record Authenticated(SessionAccount account) implements LoginOutcome {}

    /**
     * Unknown email, wrong password, or an account not allowed to sign in (Invited, Deactivated): deliberately
     * indistinguishable to the caller (FR-16).
     */
    record Rejected() implements LoginOutcome {}
}
