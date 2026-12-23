package com.example.studiobooking.classes;

import java.time.Clock;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Who teaches what (ADR-004 §2). */
@Service
public class TeachingSchedule {

    private final ClassRepository classes;
    private final Clock clock;

    TeachingSchedule(ClassRepository classes, Clock clock) {
        this.classes = classes;
        this.clock = clock;
    }

    /**
     * Scheduled classes taught by this staff member that have not started (FR-78). The caller holds the staff
     * member's account row, which class creation also takes, so the number can't change underneath it.
     */
    @Transactional(readOnly = true)
    public long countUpcomingScheduled(UUID staffId) {
        return classes.countByTeacherIdAndStatusAndStartAtAfter(staffId, ClassStatus.SCHEDULED, clock.instant());
    }
}
