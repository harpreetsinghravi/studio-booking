package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.SessionAccount;
import java.time.Clock;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Credential checks and session lookups for the auth module (OWASP Authentication Cheat Sheet):
 * <ul>
 *   <li>unknown emails and accounts that may not sign in still run a hash comparison, so response time doesn't
 *       reveal which emails exist or in what state (FR-16);
 *   <li>sign-in is allowed for Active accounts and Unconfirmed customers only (FR-15, ADR-004 §7);
 *   <li>hashes made with an outdated encoder are upgraded on successful sign-in;
 *   <li>lockout and IP limits are not here: they key on emails and addresses that may not exist (ADR-007).
 * </ul>
 */
@Service
@Transactional
public class AccountCredentials {

    private final AccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final String dummyHash;

    AccountCredentials(AccountRepository accounts, PasswordEncoder passwordEncoder, Clock clock) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.dummyHash = passwordEncoder.encode("not-a-real-password-" + UUID.randomUUID());
    }

    public LoginOutcome authenticate(String email, String rawPassword) {
        var found = accounts.findByEmail(Account.normalizeEmail(email));
        var account = found.orElse(null);
        var hash = account == null || account.getPasswordHash() == null ? dummyHash : account.getPasswordHash();
        var matches = passwordEncoder.matches(rawPassword, hash);
        if (account == null || !matches || !account.maySignIn()) {
            return new LoginOutcome.Rejected();
        }
        var id = Objects.requireNonNull(account.getId());
        if (passwordEncoder.upgradeEncoding(hash)) {
            accounts.replacePasswordHash(id, hash, passwordEncoder.encode(rawPassword));
        }
        accounts.recordSignIn(id, clock.instant());
        return new LoginOutcome.Authenticated(toSession(account));
    }

    /**
     * The account behind a session if it may still hold one: Active, or an Unconfirmed customer. Gone, Invited and
     * Deactivated accounts answer empty, which ends their sessions (ADR-004 §5).
     */
    @Transactional(readOnly = true)
    public Optional<SessionAccount> findSessionAccount(UUID id) {
        return accounts.findById(id).filter(Account::maySignIn).map(AccountCredentials::toSession);
    }

    private static SessionAccount toSession(Account account) {
        return new SessionAccount(
                Objects.requireNonNull(account.getId()),
                account.getName(),
                Objects.requireNonNull(account.getEmail()),
                account.getRole(),
                account.getStatus(),
                account.getSessionEpoch());
    }
}
