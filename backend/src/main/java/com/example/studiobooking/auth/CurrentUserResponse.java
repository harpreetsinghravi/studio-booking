package com.example.studiobooking.auth;

import com.example.studiobooking.users.Role;
import com.example.studiobooking.users.UserAccount;
import java.util.List;
import java.util.UUID;

/** Contract schema CurrentUser. */
record CurrentUserResponse(UUID id, String email, String displayName, List<Role> roles) {

    static CurrentUserResponse of(UserAccount account) {
        return new CurrentUserResponse(
                account.id(),
                account.email(),
                account.displayName(),
                account.roles().stream().sorted().toList());
    }
}
