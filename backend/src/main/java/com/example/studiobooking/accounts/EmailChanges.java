package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

/**
 * A customer's change of address (FR-24): a link to the new one, and the change when its holder uses it. The old
 * address stays until then. Both commands run in {@link AddressClaims#write}: who holds an address is judged there,
 * and a command that loses the race for it runs once more.
 */
@Service
public class EmailChanges {

    static final Duration LIFETIME = Duration.ofHours(24);

    static final String EMAIL_IN_USE = "This email address is already in use";
    private static final String OWN_ADDRESS = "That’s already the address you sign in with.";

    private final AccountRepository accounts;
    private final AccountTokens tokens;
    private final AddressClaims addresses;
    private final ConfirmationEmailLimit emailLimit;
    private final Notifications notifications;
    private final LinkProperties links;
    private final Clock clock;

    EmailChanges(
            AccountRepository accounts,
            AccountTokens tokens,
            AddressClaims addresses,
            ConfirmationEmailLimit emailLimit,
            Notifications notifications,
            LinkProperties links,
            Clock clock) {
        this.accounts = accounts;
        this.tokens = tokens;
        this.addresses = addresses;
        this.emailLimit = emailLimit;
        this.notifications = notifications;
        this.links = links;
        this.clock = clock;
    }

    /**
     * Sends a link to the new address. Nothing changes and nothing is removed until it is used. Over the hourly limit
     * of that address nothing is stored or sent and the last link keeps working; the caller answers as usual.
     *
     * <p>The session's epoch is compared under the row lock, so that a request let in before a password reset can't
     * leave a link behind after it (AC-34.5).
     */
    @PreAuthorize("hasRole('CUSTOMER')")
    public void request(int sessionEpoch, String newEmail) {
        var id = CurrentActor.id();
        var normalized = Account.normalizeEmail(newEmail);
        addresses.write(() -> {
            var account = accounts.findForUpdate(id)
                    .filter(found -> found.maySignIn() && found.getSessionEpoch() == sessionEpoch)
                    .orElseThrow(SessionEndedException::new);
            if (normalized.equals(account.getEmail())) {
                throw new ConflictException("email-in-use", OWN_ADDRESS);
            }
            if (addresses.judge(normalized) instanceof AddressClaims.Holder.Taken) {
                throw new ConflictException("email-in-use", EMAIL_IN_USE);
            }
            // Only now: a refused address takes no place (ADR-007).
            if (emailLimit.takeChangePlace(normalized)) {
                var token = tokens.issueEmailChange(id, normalized, LIFETIME);
                // No name: the address may be a stranger's, and must not get the asker's own words.
                notifications.enqueue(new EmailRequest(
                        EmailTemplate.CONFIRM_EMAIL,
                        normalized,
                        Map.of(
                                "link",
                                links.confirmEmailUrl(token),
                                "validHours",
                                String.valueOf(LIFETIME.toHours()),
                                Notifications.CHANGE_OF,
                                id.toString())));
                SecurityLog.changed("email-change-requested", id);
            }
            return id;
        });
    }

    /**
     * Uses the link: the token is the credential. An unfinished sign-up with the new address gives way; a holder that
     * may not is 409 and nothing changes, the link included (AC-34.6).
     */
    public void confirm(String token) {
        addresses.write(() -> {
            // The account first, then the token: the order of every change to an account's links.
            var account = tokens.accountIdOf(token)
                    .flatMap(accounts::findForUpdate)
                    .orElseThrow(() -> PasswordLinks.linkProblem(LinkState.INVALID));
            var link = tokens.find(token)
                    .filter(found -> found.getPurpose() == LinkPurpose.CHANGE_EMAIL && account.maySignIn())
                    .orElseThrow(() -> PasswordLinks.linkProblem(LinkState.INVALID));
            var now = clock.instant();
            var state = link.stateAt(now);
            if (state != LinkState.VALID) {
                throw PasswordLinks.linkProblem(state);
            }
            var newEmail = Objects.requireNonNull(link.getNewEmail());
            var holder = addresses.judge(newEmail);
            if (holder instanceof AddressClaims.Holder.Taken) {
                throw new ConflictException("email-in-use", EMAIL_IN_USE);
            }
            if (holder instanceof AddressClaims.Holder.Unconfirmed(var unfinished)) {
                addresses.release(unfinished);
            }
            var oldEmail = Objects.requireNonNull(account.getEmail());
            account.changeEmail(newEmail);
            link.consume(now);
            // Flushes at once, so a lost race for the address shows here.
            accounts.saveAndFlush(account);
            // A link in the old mailbox must no longer set the password (change proposal 1).
            tokens.supersedeOpen(account.requireId(), LinkPurpose.RESET_PASSWORD);
            notifications.retireAddress(oldEmail);
            SecurityLog.changed("email-changed", account.requireId());
            return account.requireId();
        });
    }
}
