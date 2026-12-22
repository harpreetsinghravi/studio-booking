package com.example.studiobooking.classes;

import java.util.UUID;
import org.springframework.stereotype.Service;

/** Who teaches what (ADR-004 §2). */
@Service
public class TeachingSchedule {

    /**
     * Scheduled classes taught by this staff member that have not started (FR-78). There are no classes yet, so none:
     * increment 1a replaces this with the query on the classes table (AC-04.3).
     */
    public long countUpcomingScheduled(UUID staffId) {
        return 0;
    }
}
