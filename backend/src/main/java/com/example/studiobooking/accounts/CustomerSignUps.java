package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.ConflictException;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

/**
 * Customer sign-up (FR-09, FR-11). No password is taken: it is chosen through the emailed link. The account, its link
 * and the queued email commit together or not at all. An address that an Active customer or staff have, in any letter
 * case, is refused and said to be taken (ASSUMPTION-19); nothing happens to that account and nothing is emailed to
 * it. An address with an unfinished sign-up is answered like a new one: the details are replaced and a new link sent.
 */
@Service
public class CustomerSignUps {

    static final String EMAIL_IN_USE = "An account with this email already exists. Sign in or reset your password.";

    private final AccountRepository accounts;
    private final AddressClaims addresses;
    private final EmailConfirmations confirmations;
    private final ConfirmationEmailLimit emailLimit;
    private final Clock clock;

    CustomerSignUps(
            AccountRepository accounts,
            AddressClaims addresses,
            EmailConfirmations confirmations,
            ConfirmationEmailLimit emailLimit,
            Clock clock) {
        this.accounts = accounts;
        this.addresses = addresses;
        this.confirmations = confirmations;
        this.emailLimit = emailLimit;
        this.clock = clock;
    }

    /**
     * The values have passed the field rules already. Returns the id of the account written, or nothing when the
     * address is over its limit of confirmation emails: then nothing is stored or sent, and the caller answers as
     * usual.
     */
    public Optional<UUID> signUp(String name, String email, @Nullable String phone) {
        var normalized = Account.normalizeEmail(email);
        return addresses.write(() -> store(name, normalized, phone));
    }

    private Optional<UUID> store(String name, String email, @Nullable String phone) {
        var holder = addresses.judge(email);
        if (holder instanceof AddressClaims.Holder.Taken) {
            throw new ConflictException("email-in-use", EMAIL_IN_USE);
        }
        // Only now: a refused address takes no place (ADR-007).
        if (!emailLimit.takePlace(email)) {
            return Optional.empty();
        }
        Account account;
        if (holder instanceof AddressClaims.Holder.Unconfirmed(var existing)) {
            existing.signUpAgain(name, phone, clock.instant());
            account = existing;
        } else {
            // Flushes at once, so a lost race for the address shows here rather than at commit.
            account = accounts.saveAndFlush(Account.unconfirmedCustomer(name, email, phone, clock.instant()));
        }
        confirmations.sendLink(account);
        return Optional.of(account.requireId());
    }
}
