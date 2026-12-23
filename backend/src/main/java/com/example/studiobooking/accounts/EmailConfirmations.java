package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The sign-up links of customers (FR-12 to FR-14, RULE-19): the email that carries one, and new ones. Using a link is
 * setting a password ({@link PasswordLinks}).
 */
@Service
@Transactional
public class EmailConfirmations {

    static final Duration LIFETIME = Duration.ofHours(24);

    private final AccountRepository accounts;
    private final AccountTokens tokens;
    private final Notifications notifications;
    private final ConfirmationEmailLimit emailLimit;
    private final LinkProperties links;

    EmailConfirmations(
            AccountRepository accounts,
            AccountTokens tokens,
            Notifications notifications,
            ConfirmationEmailLimit emailLimit,
            LinkProperties links) {
        this.accounts = accounts;
        this.tokens = tokens;
        this.notifications = notifications;
        this.emailLimit = emailLimit;
        this.links = links;
    }

    /**
     * A new link for the account of an earlier one, whatever became of that one (FR-13). Nothing happens for an unknown
     * token, a link made for something else, a finished or removed account, or an address over its hourly limit.
     */
    public void resend(String token) {
        tokens.find(token)
                .filter(found -> found.getPurpose() == LinkPurpose.CONFIRM_EMAIL)
                .flatMap(found -> accounts.findForUpdate(found.getAccountId()))
                .filter(Account::isUnconfirmedCustomer)
                .ifPresent(this::sendAnother);
    }

    /**
     * For an account that the caller has judged and locked: a new link, unless the address is over its hourly limit.
     * The earlier links stop working (FR-14).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    void sendAnother(Account account) {
        if (emailLimit.takePlace(Objects.requireNonNull(account.getEmail()))) {
            sendLink(account);
        }
    }

    /**
     * Queues the email in the caller's transaction; the caller has taken a place in the hourly limit. It carries no
     * name: anyone can sign up with another person's address, and must not be able to put their own words into the
     * studio's email.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    void sendLink(Account account) {
        var token = tokens.issue(account.requireId(), LinkPurpose.CONFIRM_EMAIL, LIFETIME);
        notifications.enqueue(new EmailRequest(
                EmailTemplate.CONFIRM_EMAIL,
                Objects.requireNonNull(account.getEmail()),
                Map.of("link", links.setPasswordUrl(token), "validHours", String.valueOf(LIFETIME.toHours()))));
    }
}
