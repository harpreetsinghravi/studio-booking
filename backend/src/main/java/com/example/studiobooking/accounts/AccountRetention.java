package com.example.studiobooking.accounts;

import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the daily run does to accounts and their links (ADR-002, FR-87 to FR-89, FR-96). Each method that changes one
 * person's account locks the row and decides again from what it then holds, so that somebody who becomes active at the
 * same moment is left alone. All rules compare against the run's own time, passed in.
 */
@Service
public class AccountRetention {

    /** The latest of email confirmation, sign-in and booking (RULE-17); greatest() ignores nulls. */
    private static final String LAST_ACTIVITY = "greatest(email_confirmed_at, last_sign_in_at, last_booking_at)";

    private static final String CUSTOMER = "role = 'CUSTOMER' and status = 'ACTIVE'";

    /** Cheap bounds only, well inside the calendar rules that are applied afterwards. */
    private static final int INACTIVE_AT_LEAST_DAYS = 690;

    private static final int UNCONFIRMED_AT_LEAST_DAYS = 6;

    private final JdbcClient jdbc;
    private final StudioTime studioTime;
    private final Notifications notifications;
    private final AccountActivity activity;
    private final ApplicationEventPublisher events;

    AccountRetention(
            JdbcClient jdbc,
            StudioTime studioTime,
            Notifications notifications,
            AccountActivity activity,
            ApplicationEventPublisher events) {
        this.jdbc = jdbc;
        this.studioTime = studioTime;
        this.notifications = notifications;
        this.activity = activity;
        this.events = events;
    }

    /**
     * Clears, up to {@code limit} at a time, the warnings that later activity has made untrue (the backstop of FR-96),
     * and those dated after {@code runAt}: a clock that was ahead made them, and the date they gave is wrong. Returns
     * how many.
     */
    @Transactional
    public int clearStaleWarnings(Instant runAt, int limit) {
        var cleared = jdbc.sql("update accounts set inactivity_warned_at = null, deletion_due_at = null where id in ("
                        + "select id from accounts where deletion_due_at is not null and (" + LAST_ACTIVITY
                        + " >= inactivity_warned_at or inactivity_warned_at > :runAt)"
                        + " order by id limit :limit for no key update) returning id")
                .param("runAt", ts(runAt))
                .param("limit", limit)
                .query(UUID.class)
                .list();
        cleared.forEach(activity::forgetWarning);
        return cleared.size();
    }

    /**
     * Takes back every pending warning and drops the warning emails still waiting. For a database restored from a dump:
     * it can't know who has signed in since it was taken, so nobody is deleted on its word, and the next daily run warns
     * again with 30 new days. Returns how many.
     */
    @Transactional
    public int clearAllWarnings() {
        var cleared = jdbc.sql("update accounts set inactivity_warned_at = null, deletion_due_at = null"
                        + " where deletion_due_at is not null")
                .update();
        notifications.skipPending(Set.of(EmailTemplate.DELETION_WARNING), Map.of(), "Restore");
        return cleared;
    }

    /** The customers whose account is to be deleted now, the longest due first (FR-88). */
    @Transactional(readOnly = true)
    public List<UUID> dueForDeletion(Instant runAt) {
        return dueForDeletion(runAt, null);
    }

    /** The same judgement for one account. Call it with the account locked. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean stillDueForDeletion(UUID id, Instant runAt) {
        return !dueForDeletion(runAt, id).isEmpty();
    }

    /**
     * Warned, the date reached, nothing done since the warning, and 23 months without activity all the same: a
     * warning alone never deletes anybody.
     */
    private List<UUID> dueForDeletion(Instant runAt, @Nullable UUID only) {
        var statement = jdbc.sql("select id, " + LAST_ACTIVITY + " as last_activity from accounts where " + CUSTOMER
                        + " and deletion_due_at <= :runAt and " + LAST_ACTIVITY + " < inactivity_warned_at"
                        + (only == null ? "" : " and id = :id") + " order by deletion_due_at, id")
                .param("runAt", ts(runAt));
        return (only == null ? statement : statement.param("id", only))
                        .query((row, index) -> new Dated(
                                row.getObject("id", UUID.class), instant(row.getObject(2, OffsetDateTime.class))))
                        .list()
                        .stream()
                        .filter(found ->
                                !studioTime.inactivityWarningDue(found.at()).isAfter(runAt))
                        .map(Dated::id)
                        .toList();
    }

    /** The customers unused for 23 months and not warned yet, the longest unused first (FR-87). */
    @Transactional(readOnly = true)
    public List<UUID> dueForWarning(Instant runAt) {
        return jdbc
                .sql("select id, " + LAST_ACTIVITY + " as last_activity from accounts where " + CUSTOMER
                        + " and deletion_due_at is null and " + LAST_ACTIVITY + " <= :coarse order by 2, id")
                .param("coarse", ts(runAt.minus(INACTIVE_AT_LEAST_DAYS, ChronoUnit.DAYS)))
                .query((row, index) ->
                        new Dated(row.getObject("id", UUID.class), instant(row.getObject(2, OffsetDateTime.class))))
                .list()
                .stream()
                .filter(found -> !studioTime.inactivityWarningDue(found.at()).isAfter(runAt))
                .map(Dated::id)
                .toList();
    }

    /**
     * Sets the deletion date and queues the warning, in one transaction: exactly one warning per spell of inactivity.
     * False when the account is no longer due once its row is held.
     */
    @Transactional
    public boolean warn(UUID id, Instant runAt) {
        var found = jdbc.sql("select name, email, deletion_due_at is not null as warned, " + LAST_ACTIVITY
                        + " as last_activity from accounts where id = :id and " + CUSTOMER + " for no key update")
                .param("id", id)
                .query((row, index) -> new Warnable(
                        row.getString("name"),
                        row.getString("email"),
                        row.getBoolean("warned"),
                        instant(row.getObject("last_activity", OffsetDateTime.class))))
                .optional()
                .orElse(null);
        if (found == null
                || found.warned()
                || studioTime.inactivityWarningDue(found.lastActivity()).isAfter(runAt)) {
            return false;
        }
        // To the minute, rounded down: the run 30 days later starts a few milliseconds sooner or later than this one.
        var warnedAt = runAt.truncatedTo(ChronoUnit.MINUTES);
        var due = studioTime.inactivityDeletionDue(warnedAt);
        jdbc.sql("update accounts set inactivity_warned_at = :warned, deletion_due_at = :due where id = :id")
                .param("warned", ts(warnedAt))
                .param("due", ts(due))
                .param("id", id)
                .update();
        notifications.enqueue(new EmailRequest(
                EmailTemplate.DELETION_WARNING,
                found.email(),
                Map.of(
                        "name",
                        found.name(),
                        "deletionDueAt",
                        due.toString(),
                        Notifications.ACCOUNT_ID,
                        id.toString())));
        return true;
    }

    /** The unfinished sign-ups whose 7 days are over (FR-89), counted from the latest sign-up. */
    @Transactional(readOnly = true)
    public List<UUID> unconfirmedDue(Instant runAt) {
        return jdbc
                .sql("""
                        select id, adult_confirmed_at from accounts
                        where role = 'CUSTOMER' and status = 'UNCONFIRMED' and adult_confirmed_at <= :coarse
                        order by id""")
                .param("coarse", ts(runAt.minus(UNCONFIRMED_AT_LEAST_DAYS, ChronoUnit.DAYS)))
                .query((row, index) ->
                        new Dated(row.getObject("id", UUID.class), instant(row.getObject(2, OffsetDateTime.class))))
                .list()
                .stream()
                .filter(found -> !studioTime.unconfirmedDeletionDue(found.at()).isAfter(runAt))
                .map(Dated::id)
                .toList();
    }

    /**
     * Deletes one unfinished sign-up, its links with it (FR-89, ADR-006 point 6). False when, with the row held, it was
     * confirmed, removed or signed up again meanwhile.
     */
    @Transactional
    public boolean deleteUnconfirmed(UUID id, Instant runAt) {
        var found = jdbc.sql("""
                        select email, adult_confirmed_at from accounts
                        where id = :id and role = 'CUSTOMER' and status = 'UNCONFIRMED' for update""")
                .param("id", id)
                .query((row, index) -> Map.entry(
                        row.getString("email"), instant(row.getObject("adult_confirmed_at", OffsetDateTime.class))))
                .optional()
                .orElse(null);
        if (found == null || studioTime.unconfirmedDeletionDue(found.getValue()).isAfter(runAt)) {
            return false;
        }
        jdbc.sql("delete from accounts where id = :id").param("id", id).update();
        notifications.cancelPendingSignUp(found.getKey());
        events.publishEvent(new UnconfirmedAccountRemoved(id));
        return true;
    }

    /** Deletes, up to {@code limit} at a time, the link tokens that expired before {@code cutoff}. */
    @Transactional
    public int purgeTokens(Instant cutoff, int limit) {
        return jdbc.sql("""
                        delete from account_tokens where id in (
                            select id from account_tokens where expires_at < :cutoff limit :limit
                            for update skip locked)""").param("cutoff", ts(cutoff)).param("limit", limit).update();
    }

    private record Dated(UUID id, Instant at) {}

    private record Warnable(String name, String email, boolean warned, Instant lastActivity) {

        @Override
        public String toString() {
            return "Warnable[warned=" + warned + "]";
        }
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(OffsetDateTime time) {
        return time.toInstant();
    }
}
