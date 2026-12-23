package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;

/** Contract schema ClassSummary: one row of the public schedule. No staff id or address, no customer data. */
public record ClassSummary(
        UUID id,
        String title,
        Instant startAt,
        String startLocal,
        Instant endAt,
        int durationMinutes,
        String teacherName,
        int capacity,
        int seatsLeft,
        ClassStatus status,
        Availability availability,
        boolean waitlistOpen) {

    /** Spring MVC logs response bodies at DEBUG: keep the teacher's name out of that text (NFR-16). */
    @Override
    public String toString() {
        return "ClassSummary[id=" + id + "]";
    }
}
