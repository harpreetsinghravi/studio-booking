package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.time.StudioTime;
import java.time.Instant;
import org.springframework.stereotype.Component;

/** What booking, joining and promotion ask of a locked class. */
@Component
class SeatRules {

    private final StudioTime studioTime;

    SeatRules(StudioTime studioTime) {
        this.studioTime = studioTime;
    }

    /** Neither cancelled nor started. */
    void requireOpen(ClassSeatSnapshot seats, Instant now) {
        if (seats.status() == ClassStatus.CANCELLED) {
            throw new BusinessRuleException("class-cancelled", "This class has been cancelled.");
        }
        if (!now.isBefore(seats.startAt())) {
            throw new BusinessRuleException("class-started", "This class has already started.");
        }
    }

    /** Before the promotion cut-off, and not recorded as closed (ADR-001 §6). Joining and promotion need it. */
    boolean waitlistOpen(ClassSeatSnapshot seats, Instant now) {
        return seats.waitlistClosedAt() == null && now.isBefore(studioTime.promotionCutoff(seats.startAt()));
    }
}
