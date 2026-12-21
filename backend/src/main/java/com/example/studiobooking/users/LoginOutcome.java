package com.example.studiobooking.users;

/** Result of checking credentials. Exhaustive: callers switch over it without a default branch. */
public sealed interface LoginOutcome {

    record Authenticated(UserAccount account) implements LoginOutcome {}

    /** Unknown email, wrong password or disabled account: deliberately indistinguishable to the caller. */
    record Rejected() implements LoginOutcome {}

    /** Correct password, but the account is locked. Only revealed to someone who knows the password. */
    record Locked() implements LoginOutcome {}
}
