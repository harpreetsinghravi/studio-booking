package com.example.studiobooking.notifications;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * The queue side of {@code email_outbox}: claim, mark sent, reschedule, fail. Plain SQL because this is a work
 * queue ({@code FOR UPDATE SKIP LOCKED}), not a domain entity. Times come from the injected Clock, never from the
 * database's now() (ADR-003).
 */
@Repository
class OutboxRepository {

    /**
     * A row claimed for sending, as stored: the sender reads template and payload one row at a time, so a row it
     * can't read fails alone. Not logged: it holds the recipient address.
     */
    record Claimed(UUID id, String template, String recipient, String payload, int attempt) {

        @Override
        public String toString() {
            return "Claimed[id=" + id + ", template=" + template + ", attempt=" + attempt + "]";
        }
    }

    /** A row given up on. */
    record Abandoned(UUID id, String template) {}

    private final JdbcClient jdbc;

    OutboxRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Marks FAILED the rows whose last allowed attempt was claimed but never recorded (the process died, or saving
     * the result failed) once the claim has expired. Claiming one again would count attempt 8, which the table
     * refuses, and roll back the whole batch. A row another transaction holds is left for a later run, so it can't
     * stop the rows behind it.
     */
    @Transactional
    List<Abandoned> failExhausted(Instant now, int maxAttempts) {
        return jdbc.sql("""
                        update email_outbox
                        set status = 'FAILED', finished_at = :now, claimed_until = null, last_error = 'ClaimExpired',
                            recipient_email = case when payload ->> 'erase' is null then recipient_email else '' end,
                            payload = case when payload ->> 'erase' is null then payload - 'link' else '{}'::jsonb end, updated_at = :now
                        where id in (
                            select id from email_outbox
                            where status = 'PENDING' and attempts >= :max
                              and (claimed_until is null or claimed_until < :now)
                            for update skip locked)
                        returning id, template""")
                .param("now", ts(now))
                .param("max", maxAttempts)
                .query((rs, n) -> new Abandoned(rs.getObject("id", UUID.class), rs.getString("template")))
                .list();
    }

    /**
     * Claims up to {@code limit} due rows: sets {@code claimed_until} and counts the attempt, so a crash between
     * sending and recording leaves the row to be re-claimed after the claim expires (at-least-once, ADR-005 §2).
     */
    @Transactional
    List<Claimed> claimDue(Instant now, Instant claimUntil, int limit, int maxAttempts) {
        var ts = ts(now);
        var rows = jdbc.sql("""
                        select id, template, recipient_email, payload::text as payload, attempts
                        from email_outbox
                        where status = 'PENDING' and next_attempt_at <= :now and attempts < :max
                          and (claimed_until is null or claimed_until < :now)
                        order by next_attempt_at
                        limit :limit
                        for update skip locked""")
                .param("now", ts)
                .param("limit", limit)
                .param("max", maxAttempts)
                .query((rs, n) -> new Claimed(
                        rs.getObject("id", UUID.class),
                        rs.getString("template"),
                        rs.getString("recipient_email"),
                        rs.getString("payload"),
                        rs.getInt("attempts") + 1))
                .list();
        for (var row : rows) {
            jdbc.sql("""
                            update email_outbox
                            set claimed_until = :until, attempts = :attempt, updated_at = :now
                            where id = :id""")
                    .param("until", ts(claimUntil))
                    .param("attempt", row.attempt())
                    .param("now", ts)
                    .param("id", row.id())
                    .update();
        }
        return rows;
    }

    /** False once a command has skipped or removed a row after it was claimed. */
    @Transactional(readOnly = true)
    boolean isPending(UUID id) {
        return jdbc.sql("select exists (select 1 from email_outbox where id = :id and status = 'PENDING')")
                .param("id", id)
                .query(Boolean.class)
                .single();
    }

    /** Gives up on a row without sending it, and without counting it as a failure. */
    @Transactional
    void markSkipped(UUID id, Instant now, String reason) {
        jdbc.sql("""
                        update email_outbox
                        set status = 'SKIPPED', finished_at = :now, claimed_until = null, last_error = :reason,
                            recipient_email = case when payload ->> 'erase' is null then recipient_email else '' end,
                            payload = case when payload ->> 'erase' is null then payload else '{}'::jsonb end, updated_at = :now
                        where id = :id and status = 'PENDING'""")
                .param("now", ts(now))
                .param("reason", reason)
                .param("id", id)
                .update();
    }

    /** Also for a row skipped while it was being sent: it did go out. */
    @Transactional
    void markSent(UUID id, Instant now) {
        jdbc.sql("""
                        update email_outbox
                        set status = 'SENT', sent_at = :now, finished_at = :now, claimed_until = null,
                            last_error = null,
                            recipient_email = case when payload ->> 'erase' is null then recipient_email else '' end,
                            payload = case when payload ->> 'erase' is null then payload - 'link' else '{}'::jsonb end, updated_at = :now
                        where id = :id""").param("now", ts(now)).param("id", id).update();
    }

    /** False, with nothing changed, if the row was skipped while it was being sent. */
    @Transactional
    boolean reschedule(UUID id, Instant now, Instant nextAttemptAt, String error) {
        return jdbc.sql("""
                        update email_outbox
                        set next_attempt_at = :next, claimed_until = null, last_error = left(:error, 200),
                            updated_at = :now
                        where id = :id and status = 'PENDING'""")
                        .param("next", ts(nextAttemptAt))
                        .param("error", error)
                        .param("now", ts(now))
                        .param("id", id)
                        .update()
                > 0;
    }

    /** False, with nothing changed, if the row was skipped while it was being sent. */
    @Transactional
    boolean markFailed(UUID id, Instant now, String error) {
        return jdbc.sql("""
                        update email_outbox
                        set status = 'FAILED', finished_at = :now, claimed_until = null,
                            last_error = left(:error, 200),
                            recipient_email = case when payload ->> 'erase' is null then recipient_email else '' end,
                            payload = case when payload ->> 'erase' is null then payload - 'link' else '{}'::jsonb end, updated_at = :now
                        where id = :id and status = 'PENDING'""")
                        .param("now", ts(now))
                        .param("error", error)
                        .param("id", id)
                        .update()
                > 0;
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
