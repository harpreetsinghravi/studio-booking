package com.example.studiobooking.classes;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The one mutex per class (ADR-001 §1). Every command that can change seats or a waitlist calls this first, before
 * it reads the clock, and before it locks any account (classes come before accounts, §2). Read with SQL, not through
 * the persistence context, because triggers change the counters behind the entity's back (§7).
 */
@Component
public class ClassLocks {

    private final JdbcClient jdbc;

    ClassLocks(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Locks the class row until the transaction ends; 404 if there is no such class. */
    @Transactional(propagation = Propagation.MANDATORY)
    public ClassSeatSnapshot lockForSeatChange(UUID classId) {
        return jdbc.sql("""
                        select capacity, confirmed_count, waiting_count, status, start_at, waitlist_closed_at
                        from classes where id = :id for update""")
                .param("id", classId)
                .query((row, index) -> {
                    var closed = row.getObject("waitlist_closed_at", OffsetDateTime.class);
                    return new ClassSeatSnapshot(
                            classId,
                            row.getInt("capacity"),
                            row.getInt("confirmed_count"),
                            row.getInt("waiting_count"),
                            ClassStatus.valueOf(row.getString("status")),
                            row.getObject("start_at", OffsetDateTime.class).toInstant(),
                            closed == null ? null : closed.toInstant());
                })
                .optional()
                .orElseThrow(ClassCatalogue::notFound);
    }
}
