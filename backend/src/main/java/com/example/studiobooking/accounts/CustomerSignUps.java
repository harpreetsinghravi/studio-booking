package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.ConflictException;
import java.time.Clock;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer sign-up (FR-09, FR-11). The account, its confirmation link and the queued email commit together or not at
 * all. An address that any account has, customer or staff, in any letter case, is refused and said to be taken
 * (ASSUMPTION-19); nothing happens to that account and nothing is emailed to it.
 */
@Service
public class CustomerSignUps {

    static final String EMAIL_IN_USE = "An account with this email already exists. Sign in or reset your password.";

    private final AccountRepository accounts;
    private final EmailConfirmations confirmations;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    CustomerSignUps(
            AccountRepository accounts,
            EmailConfirmations confirmations,
            PasswordEncoder passwordEncoder,
            Clock clock) {
        this.accounts = accounts;
        this.confirmations = confirmations;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    /** The values have passed the field rules already; the returned account is Unconfirmed. */
    @Transactional
    public SignedUp signUp(String name, String email, String password, @Nullable String phone) {
        // Before the first query: the slow hash must not run while a database connection is held.
        var hash = passwordEncoder.encode(password);
        var normalized = Account.normalizeEmail(email);
        if (accounts.existsByEmail(normalized)) {
            throw emailInUse();
        }
        var account = save(Account.unconfirmedCustomer(name, normalized, hash, phone, clock.instant()));
        confirmations.sendLink(account);
        return new SignedUp(account.requireId(), account.getStatus());
    }

    /** Flushes at once, so two sign-ups racing for one address end in a 409 here rather than at commit. */
    private Account save(Account account) {
        try {
            return accounts.saveAndFlush(account);
        } catch (DataIntegrityViolationException e) {
            if (StaffAccountStore.isEmailConflict(e)) {
                throw emailInUse();
            }
            throw e;
        }
    }

    private static ConflictException emailInUse() {
        return new ConflictException("email-in-use", EMAIL_IN_USE);
    }

    public record SignedUp(java.util.UUID id, AccountStatus status) {}
}
