package com.example.studiobooking.classes;

import com.example.studiobooking.common.time.StudioTime;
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
 * The record that a class's waitlist has closed (ADR-001 §6), for the cut-off job of the {@code booking} module.
 * Written with SQL: it is not a staff edit, so the class's version stays.
 */
@Component
public class ClassWaitlists {

    private final JdbcClient jdbc;
    private final StudioTime studioTime;

    ClassWaitlists(JdbcClient jdbc, StudioTime studioTime) {
        this.jdbc = jdbc;
        this.studioTime = studioTime;
    }

    /**
     * Classes whose cut-off has been reached and not recorded, the earliest first, however long ago (catch-up after
     * downtime). Served by ix_classes_waitlist_open. A first look only: the job checks each again under its lock.
     */
    @Transactional(readOnly = true)
    public List<UUID> dueToClose(Instant now) {
        return jdbc.sql("""
                        select id from classes
                        where waitlist_closed_at is null and start_at <= :latest
                        order by start_at, id""")
                .param("latest", utc(studioTime.latestStartPastCutoff(now)))
                .query(UUID.class)
                .list();
    }

    /** The caller holds the class lock. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void recordClosed(UUID classId, Instant now) {
        jdbc.sql("update classes set waitlist_closed_at = :now where id = :id and waitlist_closed_at is null")
                .param("now", utc(now))
                .param("id", classId)
                .update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
