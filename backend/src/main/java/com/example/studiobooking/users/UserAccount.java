package com.example.studiobooking.users;

import java.util.Set;
import java.util.UUID;

/** What other modules (auth) may know about a user who can sign in. No password hash, no lockout state. */
public record UserAccount(UUID id, String email, String displayName, Set<Role> roles) {

    public UserAccount {
        roles = Set.copyOf(roles);
    }
}
