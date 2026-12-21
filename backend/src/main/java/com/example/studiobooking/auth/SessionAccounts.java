package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.dto.SessionAccount;
import java.util.Optional;
import java.util.UUID;

/** Source of the account behind a session. Empty means the session must end. Replaced by a stub in web-slice tests. */
public interface SessionAccounts {

    Optional<SessionAccount> find(UUID accountId);
}
