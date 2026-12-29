package com.example.studiobooking.classes;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Which classes still say who was in them though their 24 months are over (FR-86, RULE-17): those whose
 * identity_retained_until is earlier than the time of the run, served by ix_classes_identity_due.
 */
@Component
public class ClassRetention {

    private static final String DUE = "identity_retained_until < :runAt and identity_removed_at is null";

    private final JdbcClient jdbc;

    ClassRetention(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<UUID> identityDue(Instant runAt) {
        return jdbc.sql("select id from classes where " + DUE + " order by identity_retained_until, id")
                .param("runAt", ts(runAt))
                .query(UUID.class)
                .list();
    }

    /** Takes the class lock (ADR-001) if the class is still due; false, with nothing locked, if it isn't. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean lockIfIdentityDue(UUID classId, Instant runAt) {
        return jdbc.sql("select id from classes where id = :id and " + DUE + " for update")
                .param("id", classId)
                .param("runAt", ts(runAt))
                .query(UUID.class)
                .optional()
                .isPresent();
    }

    /** In the transaction that removed the links. No version bump: nothing an editor sees changes. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void recordIdentityRemoved(UUID classId, Instant now) {
        jdbc.sql("update classes set identity_removed_at = :now where id = :id")
                .param("now", ts(now))
                .param("id", classId)
                .update();
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
