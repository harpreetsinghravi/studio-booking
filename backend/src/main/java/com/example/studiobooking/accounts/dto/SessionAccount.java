package com.example.studiobooking.accounts.dto;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import java.util.UUID;

/**
 * What the auth module may know about an account that can hold a session: no password hash, no activity data.
 * {@code email} is never null here, because only accounts allowed to sign in are returned.
 */
public record SessionAccount(UUID id, String name, String email, Role role, AccountStatus status, int sessionEpoch) {

    @Override
    public String toString() {
        return "SessionAccount[id=" + id + ", role=" + role + ", status=" + status + "]";
    }
}
