package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Issues a SET_PASSWORD link (72 h, FR-74) and queues the email, in the caller's transaction. */
@Component
class StaffInvitations {

    static final Duration SET_PASSWORD_LIFETIME = Duration.ofHours(72);

    private final AccountTokens tokens;
    private final Notifications notifications;
    private final LinkProperties links;

    StaffInvitations(AccountTokens tokens, Notifications notifications, LinkProperties links) {
        this.tokens = tokens;
        this.notifications = notifications;
        this.links = links;
    }

    /** The account's unused set-password link stops working. Returns false if it had none. */
    @Transactional(propagation = Propagation.MANDATORY)
    boolean withdrawSetPasswordLink(Account account) {
        return tokens.supersedeOpen(Objects.requireNonNull(account.getId()), LinkPurpose.SET_PASSWORD) > 0;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    void sendSetPasswordLink(Account account) {
        var token =
                tokens.issue(Objects.requireNonNull(account.getId()), LinkPurpose.SET_PASSWORD, SET_PASSWORD_LIFETIME);
        var recipient = Objects.requireNonNull(account.getEmail());
        notifications.enqueue(new EmailRequest(
                EmailTemplate.SET_PASSWORD,
                recipient,
                Map.of(
                        "name", account.getName(),
                        "roleLabel", account.getRole() == Role.ADMIN ? "Admin" : "Teacher",
                        "link", links.setPasswordUrl(token),
                        "validHours", String.valueOf(SET_PASSWORD_LIFETIME.toHours()))));
    }
}
