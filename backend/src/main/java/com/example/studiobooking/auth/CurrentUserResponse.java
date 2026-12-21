package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.dto.SessionAccount;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;

/** Contract schema CurrentUser. */
@Schema(name = "CurrentUser")
record CurrentUserResponse(UUID id, String name, String email, Role role, AccountStatus status) {

    /** Spring MVC logs response bodies at DEBUG: keep the name and address out of that text (NFR-16). */
    @Override
    public String toString() {
        return "CurrentUser[id=" + id + ", role=" + role + ", status=" + status + "]";
    }

    static CurrentUserResponse of(SessionAccount account) {
        return new CurrentUserResponse(account.id(), account.name(), account.email(), account.role(), account.status());
    }
}
