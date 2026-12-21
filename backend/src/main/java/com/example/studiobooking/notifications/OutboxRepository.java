package com.example.studiobooking.notifications;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * The queue side of {@code email_outbox}: claim, mark sent, reschedule, fail. Plain SQL because this is a work
 * queue ({@code FOR UPDATE SKIP LOCKED}), not a domain entity. Times come from the injected Clock, never from the
 * database's now() (ADR-003).
 */
@Repository
class OutboxRepository {

    private static final TypeReference<java.util.Map<String, String>> PAYLOAD = new TypeReference<>() {};

    /** A row claimed for sending. Not logged: it holds the recipient address. */
    record Claimed(
            UUID id, EmailTemplate template, String recipient, java.util.Map<String, String> payload, int attempt) {

        @Override
        public String toString() {
            return "Claimed[id=" + id + ", template=" + template + ", attempt=" + attempt + "]";
        }
    }

    private final JdbcClient jdbc;
    private final JsonMapper json;

    OutboxRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * Claims up to {@code limit} due rows: sets {@code claimed_until} and counts the attempt, so a crash between
     * sending and recording leaves the row to be re-claimed after the claim expires (at-least-once, ADR-005 §2).
     */
    @Transactional
    List<Claimed> claimDue(Instant now, Instant claimUntil, int limit) {
        var ts = ts(now);
        var rows = jdbc.sql("""
                        select id, template, recipient_email, payload::text as payload, attempts
                        from email_outbox
                        where status = 'PENDING' and next_attempt_at <= :now
                          and (claimed_until is null or claimed_until < :now)
                        order by next_attempt_at
                        limit :limit
                        for update skip locked""")
                .param("now", ts)
                .param("limit", limit)
                .query((rs, n) -> new Claimed(
                        rs.getObject("id", UUID.class),
                        EmailTemplate.valueOf(rs.getString("template")),
                        rs.getString("recipient_email"),
                        json.readValue(rs.getString("payload"), PAYLOAD),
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

    @Transactional
    void markSent(UUID id, Instant now) {
        jdbc.sql("""
                        update email_outbox
                        set status = 'SENT', sent_at = :now, finished_at = :now, claimed_until = null,
                            last_error = null, updated_at = :now
                        where id = :id""").param("now", ts(now)).param("id", id).update();
    }

    @Transactional
    void reschedule(UUID id, Instant now, Instant nextAttemptAt, String error) {
        jdbc.sql("""
                        update email_outbox
                        set next_attempt_at = :next, claimed_until = null, last_error = left(:error, 200),
                            updated_at = :now
                        where id = :id""")
                .param("next", ts(nextAttemptAt))
                .param("error", error)
                .param("now", ts(now))
                .param("id", id)
                .update();
    }

    @Transactional
    void markFailed(UUID id, Instant now, String error) {
        jdbc.sql("""
                        update email_outbox
                        set status = 'FAILED', finished_at = :now, claimed_until = null,
                            last_error = left(:error, 200), updated_at = :now
                        where id = :id""")
                .param("now", ts(now))
                .param("error", error)
                .param("id", id)
                .update();
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
