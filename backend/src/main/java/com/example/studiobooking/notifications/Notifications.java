package com.example.studiobooking.notifications;

import com.example.studiobooking.common.security.CurrentActor;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Queues an email in the caller's transaction (ADR-005 §1). If the business change rolls back, no email exists; if it
 * commits, the email is durably queued and the sender job delivers it, retrying as needed. A failing mail server
 * never undoes the business change (FR-53, NFR-08).
 */
@Service
public class Notifications {

    private static final Logger log = LoggerFactory.getLogger(Notifications.class);

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Clock clock;

    Notifications(JdbcClient jdbc, JsonMapper json, Clock clock) {
        this.jdbc = jdbc;
        this.json = json;
        this.clock = clock;
    }

    /** Must run inside a transaction: the row commits or rolls back with the caller's change. */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID enqueue(EmailRequest request) {
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        var actor = CurrentActor.id();
        return jdbc.sql("""
                        insert into email_outbox
                            (id, template, recipient_email, payload, next_attempt_at,
                             created_at, updated_at, created_by, updated_by)
                        values (uuidv7(), :template, :recipient, cast(:payload as jsonb), :now,
                                :now, :now, :actor, :actor)
                        returning id""")
                .param("template", request.template().name())
                .param("recipient", request.recipient())
                .param("payload", json.writeValueAsString(request.payload()))
                .param("now", now)
                .param("actor", actor)
                .query(UUID.class)
                .single();
    }

    /**
     * Marks SKIPPED, in the caller's transaction, the emails still waiting that the caller's change makes untrue:
     * those of these templates whose payload holds {@code id} under {@code payloadKey}. They stay in the outbox with
     * the reason and are never sent. One the sender is delivering at this moment may still arrive.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void skipPending(Set<EmailTemplate> templates, String payloadKey, UUID id, String reason) {
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        jdbc.sql("""
                        update email_outbox
                        set status = 'SKIPPED', finished_at = :now, claimed_until = null, last_error = :reason,
                            updated_at = :now, updated_by = :actor
                        where status = 'PENDING' and template in (:templates) and payload ->> :key = :id
                        returning id, template""")
                .param("now", now)
                .param("reason", reason)
                .param("actor", CurrentActor.id())
                .param("templates", templates.stream().map(EmailTemplate::name).toList())
                .param("key", payloadKey)
                .param("id", id.toString())
                .query((row, index) -> Map.entry(row.getString("id"), row.getString("template")))
                .list()
                .forEach(skipped -> log.info(
                        "email-skipped outboxId={} template={} reason={}",
                        skipped.getKey(),
                        skipped.getValue(),
                        reason));
    }

    /**
     * Removes the emails still waiting to be sent to this address, in the caller's transaction: used when the
     * address is erased, so neither it nor the queued name and link stay, or are sent later (FR-77). An email the
     * sender is delivering at this moment may still arrive. Returns how many rows were removed.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public int cancelPending(String recipient) {
        return jdbc.sql("delete from email_outbox where status = 'PENDING' and recipient_email = :recipient")
                .param("recipient", recipient)
                .update();
    }
}
