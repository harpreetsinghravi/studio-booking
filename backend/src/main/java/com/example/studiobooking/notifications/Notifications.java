package com.example.studiobooking.notifications;

import com.example.studiobooking.common.security.CurrentActor;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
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
}
