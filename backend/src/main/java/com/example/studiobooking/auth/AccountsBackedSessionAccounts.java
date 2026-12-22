package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountCredentials;
import com.example.studiobooking.accounts.dto.SessionAccount;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** One primary-key read per authenticated request (ADR-004 §5). */
@Component
class AccountsBackedSessionAccounts implements SessionAccounts {

    private final AccountCredentials credentials;

    AccountsBackedSessionAccounts(AccountCredentials credentials) {
        this.credentials = credentials;
    }

    @Override
    public Optional<SessionAccount> find(UUID accountId) {
        return credentials.findSessionAccount(accountId);
    }
}
