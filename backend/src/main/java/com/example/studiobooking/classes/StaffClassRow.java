package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;

/** The columns one back-office row needs: the description stays in the database. */
record StaffClassRow(
        UUID id,
        String title,
        Instant startAt,
        int durationMinutes,
        UUID teacherId,
        int capacity,
        int confirmedCount,
        int waitingCount,
        ClassStatus status) {}
