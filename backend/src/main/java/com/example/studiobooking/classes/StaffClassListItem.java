package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;

/** Contract schema StaffClassListItem: one row of the back-office list, with counts only, never who booked. */
public record StaffClassListItem(
        UUID id,
        String title,
        Instant startAt,
        String startLocal,
        int durationMinutes,
        String teacherName,
        int capacity,
        int confirmedCount,
        int waitingCount,
        ClassStatus status,
        boolean started) {}
