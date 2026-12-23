package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema ClassDetails: the summary plus what the details page adds (FR-05). */
public record ClassDetails(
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
        boolean waitlistOpen,
        @Nullable String priceUsd,
        Instant promotionCutoff,
        String description,
        boolean started,
        Instant cancelByIfBookedNow,
        boolean cancellableOnlineIfBookedNow) {

    @Override
    public String toString() {
        return "ClassDetails[id=" + id + "]";
    }
}
