package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Email-confirmation links (FR-12 to FR-14, RULE-19). Every change locks the account row first and the link second,
 * the lock order of {@link AccountRepository}: two uses of one link, or a use and a resend, happen one after the
 * other.
 */
@Service
@Transactional
public class EmailConfirmations {

    static final Duration LIFETIME = Duration.ofHours(24);

    private final AccountRepository accounts;
    private final AccountTokens tokens;
    private final Notifications notifications;
    private final LinkProperties links;
    private final Clock clock;

    EmailConfirmations(
            AccountRepository accounts,
            AccountTokens tokens,
            Notifications notifications,
            LinkProperties links,
            Clock clock) {
        this.accounts = accounts;
        this.tokens = tokens;
        this.notifications = notifications;
        this.links = links;
        this.clock = clock;
    }

    /**
     * Uses a confirmation link. Any confirmation link of an account that is already confirmed answers
     * ALREADY_CONFIRMED (AC-16.4). Email-change links come with their own increment and are not valid yet.
     */
    EmailConfirmationResponse confirm(String token) {
        var account = tokens.accountIdOf(token)
                .flatMap(accounts::findForUpdate)
                .orElseThrow(() -> PasswordLinks.linkProblem(LinkState.INVALID));
        var link = tokens.findForUpdate(token)
                .filter(found -> found.getPurpose() == LinkPurpose.CONFIRM_EMAIL)
                .orElseThrow(() -> PasswordLinks.linkProblem(LinkState.INVALID));
        if (account.getStatus() == AccountStatus.ACTIVE) {
            return EmailConfirmationResponse.alreadyConfirmed();
        }
        var now = clock.instant();
        var state = link.stateAt(now);
        if (state != LinkState.VALID) {
            throw PasswordLinks.linkProblem(state);
        }
        account.confirmEmail(now);
        link.consume(now);
        return EmailConfirmationResponse.confirmed();
    }

    /**
     * Whom a request for a new link is about: the account of the posted confirmation link (whatever became of the
     * link), else the signed-in account. Empty unless that account is an Unconfirmed customer.
     */
    @Transactional(readOnly = true)
    public Optional<PendingConfirmation> pendingFor(@Nullable String token, @Nullable UUID signedInAccountId) {
        var fromToken = Optional.ofNullable(token)
                .flatMap(tokens::find)
                .filter(found -> found.getPurpose() == LinkPurpose.CONFIRM_EMAIL)
                .map(AccountToken::getAccountId);
        return fromToken
                .or(() -> Optional.ofNullable(signedInAccountId))
                .flatMap(accounts::findById)
                .filter(account -> account.getStatus() == AccountStatus.UNCONFIRMED)
                .map(account ->
                        new PendingConfirmation(account.requireId(), Objects.requireNonNull(account.getEmail())));
    }

    /** A new link; the earlier ones stop working (FR-14). Nothing happens if the account has been confirmed. */
    public void resend(UUID accountId) {
        accounts.findForUpdate(accountId)
                .filter(account -> account.getStatus() == AccountStatus.UNCONFIRMED)
                .ifPresent(this::sendLink);
    }

    /**
     * Queues the confirmation email in the caller's transaction. It carries no name: anyone can sign up with another
     * person's address, and must not be able to put their own words into the studio's email.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    void sendLink(Account account) {
        var token = tokens.issue(account.requireId(), LinkPurpose.CONFIRM_EMAIL, LIFETIME);
        notifications.enqueue(new EmailRequest(
                EmailTemplate.CONFIRM_EMAIL,
                Objects.requireNonNull(account.getEmail()),
                Map.of("link", links.confirmEmailUrl(token), "validHours", String.valueOf(LIFETIME.toHours()))));
    }

    /** The address is the key of the hourly limit; it is never printed. */
    public record PendingConfirmation(UUID accountId, String email) {

        @Override
        public String toString() {
            return "PendingConfirmation[accountId=" + accountId + "]";
        }
    }
}
