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

    /** A payload key: once the row has finished, its address and content are removed. */
    public static final String ERASE_WHEN_FINISHED = "erase";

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
     * those of these templates whose payload holds every entry of {@code match}. They stay in the outbox with
     * the reason and are never sent. One the sender is delivering at this moment may still arrive.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void skipPending(Set<EmailTemplate> templates, Map<String, String> match, String reason) {
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        jdbc.sql("""
                        update email_outbox
                        set status = 'SKIPPED', finished_at = :now, claimed_until = null, last_error = :reason,
                            updated_at = :now, updated_by = :actor,
                            recipient_email = case when payload ->> 'erase' is null then recipient_email else '' end,
                            payload = case when payload ->> 'erase' is null then payload else '{}'::jsonb end
                        where status = 'PENDING' and template in (:templates) and payload @> cast(:match as jsonb)
                        returning id, template""")
                .param("now", now)
                .param("reason", reason)
                .param("actor", CurrentActor.id())
                .param("templates", templates.stream().map(EmailTemplate::name).toList())
                .param("match", json.writeValueAsString(match))
                .query((row, index) -> Map.entry(row.getString("id"), row.getString("template")))
                .list()
                .forEach(skipped -> log.info(
                        "email-skipped outboxId={} template={} reason={}",
                        skipped.getKey(),
                        skipped.getValue(),
                        reason));
    }

    /**
     * For a closed account, in the caller's transaction, so that no copy of the address or name stays (FR-84,
     * NFR-17). Emails that have finished keep their row (the record that something was sent) without address and
     * content. Waiting link emails are skipped: their links die with the account. The other waiting emails are still
     * true, are sent, and are emptied in the same way as soon as they have finished.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void eraseRecipient(String recipient) {
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        jdbc.sql("""
                        update email_outbox
                        set status = 'SKIPPED', finished_at = :now, claimed_until = null,
                            last_error = 'AccountClosed', updated_at = :now
                        where status = 'PENDING' and recipient_email = :recipient
                          and template in ('CONFIRM_EMAIL', 'RESET_PASSWORD', 'SET_PASSWORD', 'DELETION_WARNING')""").param("now", now).param("recipient", recipient).update();
        jdbc.sql("""
                        update email_outbox
                        set recipient_email = '', payload = '{}'::jsonb, updated_at = :now
                        where status <> 'PENDING' and recipient_email = :recipient""").param("now", now).param("recipient", recipient).update();
        jdbc.sql("""
                        update email_outbox
                        set payload = payload || jsonb_build_object(cast(:erase as text), 'true'), updated_at = :now
                        where status = 'PENDING' and recipient_email = :recipient""")
                .param("erase", ERASE_WHEN_FINISHED)
                .param("now", now)
                .param("recipient", recipient)
                .update();
    }

    /**
     * For a closure applied again after a restore (ADR-006), before {@link #eraseRecipient}: every email still
     * waiting for this address is skipped and emptied. What the dump holds as waiting was sent or made untrue long
     * ago, and its receiver has closed their account.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void skipAllPending(String recipient) {
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        jdbc.sql("""
                        update email_outbox
                        set status = 'SKIPPED', finished_at = :now, claimed_until = null, recipient_email = '',
                            payload = '{}'::jsonb, last_error = 'AccountClosed', updated_at = :now
                        where status = 'PENDING' and recipient_email = :recipient""").param("now", now).param("recipient", recipient).update();
    }

    /** Takes a closed account's id out of the "who did it" columns of the outbox. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void forgetActor(UUID accountId) {
        jdbc.sql("""
                        update email_outbox
                        set created_by = nullif(created_by, :id), updated_by = nullif(updated_by, :id)
                        where created_by = :id or updated_by = :id""").param("id", accountId).update();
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
