package com.example.studiobooking.accounts;

import com.example.studiobooking.notifications.Notifications;
import java.sql.SQLException;
import java.util.Objects;
import java.util.function.Supplier;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The one place that judges who holds an address, for every write that stores one (ADR-004 §9): an unfinished sign-up
 * never blocks an address, an Active customer and staff always do. Sign-up, staff invitation and the first-admin
 * invitation run their command through {@link #write}.
 */
@Component
public class AddressClaims {

    private static final String EMAIL_CONSTRAINT = "uq_accounts_email";

    private final AccountRepository accounts;
    private final Notifications notifications;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate transaction;

    AddressClaims(
            AccountRepository accounts,
            Notifications notifications,
            ApplicationEventPublisher events,
            PlatformTransactionManager transactionManager) {
        this.accounts = accounts;
        this.notifications = notifications;
        this.events = events;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /**
     * Runs the command in its own transaction. A command that lost the race for its address (the unique index, or a
     * holder that changed between two looks) runs once more and then sees the winner's row; losing twice is 503 busy.
     * The command must read everything it decides on inside itself.
     */
    public <T> T write(Supplier<T> command) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("AddressClaims.write must start the transaction itself");
        }
        try {
            return transaction.execute(status -> command.get());
        } catch (RuntimeException first) {
            if (!isLostRace(first)) {
                throw first;
            }
        }
        try {
            return transaction.execute(status -> command.get());
        } catch (RuntimeException second) {
            if (!isLostRace(second)) {
                throw second;
            }
            throw new CannotAcquireLockException("The address was claimed by others twice", second);
        }
    }

    /**
     * Who holds this (normalised) address. An Active customer or staff row is only read, never locked, so it can't be
     * part of a deadlock and a refusal never waits. An unfinished sign-up comes back locked.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    Holder judge(String email) {
        var status = accounts.findStatusByEmail(email).orElse(null);
        if (status == null) {
            return new Holder.Free();
        }
        if (status != AccountStatus.UNCONFIRMED) {
            return new Holder.Taken();
        }
        var locked = accounts.lockUnconfirmed(email).orElse(null);
        if (locked != null) {
            return new Holder.Unconfirmed(locked);
        }
        // Activated or removed while we waited.
        var now = accounts.findStatusByEmail(email).orElse(null);
        if (now == null) {
            return new Holder.Free();
        }
        if (now != AccountStatus.UNCONFIRMED) {
            return new Holder.Taken();
        }
        throw new LostRace();
    }

    /**
     * Removes an unfinished sign-up that the caller holds locked, with its links (by cascade) and the emails still
     * waiting to go to it. Flushed at once: Hibernate would otherwise insert the new holder first.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    void release(Account unconfirmed) {
        if (!unconfirmed.isUnconfirmedCustomer()) {
            throw new IllegalStateException("Only an unfinished sign-up gives way");
        }
        var id = unconfirmed.requireId();
        var email = Objects.requireNonNull(unconfirmed.getEmail());
        accounts.delete(unconfirmed);
        accounts.flush();
        notifications.cancelPending(email);
        events.publishEvent(new UnconfirmedAccountRemoved(id));
    }

    sealed interface Holder {

        record Free() implements Holder {}

        /** Locked until the transaction ends. */
        record Unconfirmed(Account account) implements Holder {}

        /** An Active customer or a staff account. */
        record Taken() implements Holder {}
    }

    /** Thrown when the holder changed under the command's feet; {@link #write} runs it again. */
    static final class LostRace extends RuntimeException {

        private static final long serialVersionUID = 1L;
    }

    private static boolean isLostRace(RuntimeException e) {
        return e instanceof LostRace
                || (e instanceof DataIntegrityViolationException violation && isEmailConflict(violation));
    }

    /**
     * True if the exception is the unique-email violation. Read from the driver's own messages too: for an insert sent
     * as a batch, Hibernate reports no constraint name. The message names the constraint only, never the address
     * (logServerErrorDetail is off), and it is not logged here.
     */
    private static boolean isEmailConflict(DataIntegrityViolationException e) {
        for (Throwable cause = e.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof ConstraintViolationException violation
                    && EMAIL_CONSTRAINT.equals(violation.getConstraintName())) {
                return true;
            }
            if (cause instanceof SQLException sql && namesEmailConstraint(sql)) {
                return true;
            }
        }
        return false;
    }

    private static boolean namesEmailConstraint(SQLException first) {
        for (SQLException sql = first; sql != null; sql = sql.getNextException()) {
            var message = sql.getMessage();
            if (message != null && message.contains("\"" + EMAIL_CONSTRAINT + "\"")) {
                return true;
            }
        }
        return false;
    }
}
