package com.example.studiobooking.classes;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** The columns one schedule row needs: the description stays in the database. */
record ScheduleRow(
        UUID id,
        String title,
        Instant startAt,
        int durationMinutes,
        UUID teacherId,
        int capacity,
        int confirmedCount,
        ClassStatus status,
        @Nullable Instant waitlistClosedAt,
        @Nullable BigDecimal priceUsd) {}
