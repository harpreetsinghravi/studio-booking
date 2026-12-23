package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** A class's seats as the database holds them at the moment its row was locked (ADR-001 §7). */
public record ClassSeatSnapshot(
        UUID classId,
        int capacity,
        int confirmedCount,
        int waitingCount,
        ClassStatus status,
        Instant startAt,
        @Nullable Instant waitlistClosedAt) {}
