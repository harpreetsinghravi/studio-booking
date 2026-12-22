package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema StaffClass: a class as the back office sees it. */
public record StaffClass(
        UUID id,
        String title,
        String description,
        Instant startAt,
        String startLocal,
        Instant endAt,
        int durationMinutes,
        UUID teacherId,
        String teacherName,
        int capacity,
        @Nullable String priceUsd,
        ClassStatus status,
        int confirmedCount,
        int waitingCount,
        boolean hasHistory,
        boolean timeLocked,
        boolean started,
        Instant promotionCutoff,
        @Nullable Instant cancelledAt,
        Instant createdAt,
        Instant updatedAt,
        long version) {

    @Override
    public String toString() {
        return "StaffClass[id=" + id + ", version=" + version + "]";
    }
}
