package com.example.studiobooking.support;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Test fixture: writes classes with plain SQL and sets their seat counters directly, because nothing can book yet
 * (dev-plan.md §2: replaced by real bookings in 2b). Times are studio wall-clock times.
 */
@Component
@Transactional // the pool runs with auto-commit off: statements outside a transaction are never committed
public class TestClasses {

    private static final ZoneId STUDIO = ZoneId.of("America/New_York");

    private final JdbcClient jdbc;

    TestClasses(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public static OffsetDateTime studioTime(String local) {
        return OffsetDateTime.ofInstant(
                LocalDateTime.parse(local).atZone(STUDIO).toInstant(), ZoneOffset.UTC);
    }

    public UUID scheduled(UUID teacherId, String title, String startLocal, int capacity) {
        var id = UUID.randomUUID();
        var start = studioTime(startLocal);
        jdbc.sql("""
                        insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity,
                                             status, identity_retained_until)
                        values (:id, :title, 'A fixture class for tests.', :start, 120, :teacher, :capacity,
                                'SCHEDULED', :until)""")
                .param("id", id)
                .param("title", title)
                .param("start", start)
                .param("teacher", teacherId)
                .param("capacity", capacity)
                .param("until", start.plusMonths(24))
                .update();
        return id;
    }

    public void seats(UUID id, int confirmed, int waiting) {
        jdbc.sql("update classes set confirmed_count = :confirmed, waiting_count = :waiting where id = :id")
                .param("confirmed", confirmed)
                .param("waiting", waiting)
                .param("id", id)
                .update();
    }

    public void cancel(UUID id) {
        jdbc.sql("update classes set status = 'CANCELLED', cancelled_at = now() where id = :id")
                .param("id", id)
                .update();
    }

    /** As the booking triggers will leave it once a class has had a booking or waitlist entry. */
    public void history(UUID id) {
        jdbc.sql("update classes set has_history = true where id = :id")
                .param("id", id)
                .update();
    }

    public void closeWaitlist(UUID id) {
        jdbc.sql("update classes set waitlist_closed_at = now() where id = :id")
                .param("id", id)
                .update();
    }

    public long count() {
        return jdbc.sql("select count(*) from classes").query(Long.class).single();
    }

    public void clear() {
        jdbc.sql("delete from classes").update();
    }
}
