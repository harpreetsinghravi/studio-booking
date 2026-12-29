package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Activity of an account (RULE-17), written without touching the row's version: two sign-ins of one account at the
 * same moment must both succeed, and a booking must not turn an edit under way into a stale one. Activity clears a
 * pending inactivity deletion in the same statement (FR-96) and drops the warning email if it hasn't left yet. The
 * statement waits for whoever holds the row (a closure, the daily run) and then judges the row as that left it.
 */
@Component
class AccountActivity {

    private final JdbcClient jdbc;
    private final Notifications notifications;

    AccountActivity(JdbcClient jdbc, Notifications notifications) {
        this.jdbc = jdbc;
        this.notifications = notifications;
    }

    /** False when there is no such account any more. */
    @Transactional(propagation = Propagation.MANDATORY)
    boolean signIn(UUID id, Instant now) {
        return record(id, now, """
                update accounts set last_sign_in_at = :now, inactivity_warned_at = null, deletion_due_at = null
                where id = :id
                returning old.deletion_due_at is not null""");
    }

    /** False when there is no Active customer with this id. */
    @Transactional(propagation = Propagation.MANDATORY)
    boolean booking(UUID id, Instant now) {
        return record(id, now, """
                update accounts set last_booking_at = :now, inactivity_warned_at = null, deletion_due_at = null
                where id = :id and role = 'CUSTOMER' and status = 'ACTIVE'
                returning old.deletion_due_at is not null""");
    }

    private boolean record(UUID id, Instant now, String update) {
        var warned = jdbc.sql(update)
                .param("now", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .param("id", id)
                .query(Boolean.class)
                .optional();
        if (warned.orElse(false)) {
            forgetWarning(id);
        }
        return warned.isPresent();
    }

    /** A warning that stopped being true before it was sent is never sent (ADR-005). */
    @Transactional(propagation = Propagation.MANDATORY)
    void forgetWarning(UUID id) {
        notifications.skipPending(
                Set.of(EmailTemplate.DELETION_WARNING), Map.of(Notifications.ACCOUNT_ID, id.toString()), "Activity");
    }
}
