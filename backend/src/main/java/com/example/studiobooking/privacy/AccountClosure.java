package com.example.studiobooking.privacy;

import com.example.studiobooking.accounts.CustomerAccounts;
import com.example.studiobooking.booking.BookingRecords;
import com.example.studiobooking.booking.SeatReleases;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * Closes a customer account (FR-83 to FR-85, ADR-006), all in one transaction: what is ahead is cancelled and freed
 * seats go to the waitlists, every record loses its link to the person, the account is deleted and the closure is
 * recorded. Lock order: the classes in id order, then the account (ADR-001 §2). Who may ask is the caller's business.
 */
@Component
class AccountClosure {

    private final SeatReleases seats;
    private final BookingRecords records;
    private final CustomerAccounts accounts;
    private final Notifications notifications;
    private final ClosureRecords closures;
    private final ClosureExport export;
    private final TransactionRetry retry;
    private final Clock clock;

    AccountClosure(
            SeatReleases seats,
            BookingRecords records,
            CustomerAccounts accounts,
            Notifications notifications,
            ClosureRecords closures,
            ClosureExport export,
            TransactionRetry retry,
            Clock clock) {
        this.seats = seats;
        this.records = records;
        this.accounts = accounts;
        this.notifications = notifications;
        this.closures = closures;
        this.export = export;
        this.retry = retry;
        this.clock = clock;
    }

    /**
     * Closes it now, with the account-closed email, and appends to the closure log after the commit.
     *
     * @param sessionEpoch of the session that asks, or null when nobody is signed in (a job)
     * @throws SessionEndedException when a signed-in caller's account is gone or its sessions were ended meanwhile
     */
    void close(UUID customerId, ClosureReason reason, @Nullable Integer sessionEpoch) {
        boolean closed = retry.execute(() -> closeLocked(customerId, reason, sessionEpoch, null));
        if (!closed && sessionEpoch != null) {
            throw new SessionEndedException();
        }
        export.exportPending();
    }

    /**
     * Closes again an account that a restore brought back, without any email to its owner (ADR-006). False when there
     * is no such account.
     */
    boolean replay(UUID customerId, Instant closedAt) {
        return retry.execute(() -> closeLocked(customerId, ClosureReason.CUSTOMER, null, closedAt));
    }

    private boolean closeLocked(
            UUID customerId, ClosureReason reason, @Nullable Integer sessionEpoch, @Nullable Instant replayOf) {
        var locked = seats.lockHeldClasses(customerId, replayOf != null ? replayOf : clock.instant());
        var account = accounts.lockForClosure(customerId).orElse(null);
        if (account == null) {
            return false;
        }
        if (sessionEpoch != null && sessionEpoch != account.sessionEpoch()) {
            throw new SessionEndedException();
        }
        var now = clock.instant();
        var closedAt = replayOf != null ? replayOf : now;
        seats.release(customerId, locked, closedAt, now);
        if (replayOf != null) {
            // Nothing from the restored outbox goes to a person who closed their account.
            notifications.skipAllPending(account.email());
        }
        notifications.eraseRecipient(account.email());
        if (replayOf == null) {
            notifications.enqueue(new EmailRequest(
                    EmailTemplate.ACCOUNT_CLOSED,
                    account.email(),
                    Map.of("name", account.name(), Notifications.ERASE_WHEN_FINISHED, "true")));
        }
        // Last of the writes about others: the promotions and emails above recorded this account as their actor.
        records.forget(customerId);
        notifications.forgetActor(customerId);
        accounts.delete(customerId);
        closures.add(customerId, closedAt, reason, replayOf == null ? null : now);
        SecurityLog.changed(replayOf == null ? "account-closed" : "account-closure-replayed", customerId);
        return true;
    }
}
