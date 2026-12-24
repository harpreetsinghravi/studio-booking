package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sends a 60-minute reset link to an Active account, and a new sign-up link to a customer who never used the first
 * one (FR-20). Unknown, Invited and Deactivated addresses get nothing and nobody is told. Its running time does depend on the account, so the web layer calls it off the
 * request thread (auth.PasswordResetRequests) and the answer never waits for it.
 */
@Service
public class PasswordResets {

    static final Duration LIFETIME = Duration.ofMinutes(60);

    private final AccountRepository accounts;
    private final AccountTokens tokens;
    private final Notifications notifications;
    private final EmailConfirmations confirmations;
    private final LinkProperties links;

    PasswordResets(
            AccountRepository accounts,
            AccountTokens tokens,
            Notifications notifications,
            EmailConfirmations confirmations,
            LinkProperties links) {
        this.confirmations = confirmations;
        this.accounts = accounts;
        this.tokens = tokens;
        this.notifications = notifications;
        this.links = links;
    }

    /** The account row is locked, so requests at the same moment leave exactly one usable link (the newest). */
    @Transactional
    public void sendResetLink(String email) {
        var account =
                accounts.findByEmailForUpdate(Account.normalizeEmail(email)).orElse(null);
        if (account == null) {
            return;
        }
        if (account.isUnconfirmedCustomer()) {
            confirmations.sendAnother(account);
            return;
        }
        if (account.getStatus() != AccountStatus.ACTIVE) {
            return;
        }
        var name = account.getName();
        var recipient = Objects.requireNonNull(account.getEmail());
        var token = tokens.issue(Objects.requireNonNull(account.getId()), LinkPurpose.RESET_PASSWORD, LIFETIME);
        notifications.enqueue(new EmailRequest(
                EmailTemplate.RESET_PASSWORD,
                recipient,
                Map.of(
                        "name", name,
                        "link", links.setPasswordUrl(token),
                        "validMinutes", String.valueOf(LIFETIME.toMinutes()))));
    }
}
