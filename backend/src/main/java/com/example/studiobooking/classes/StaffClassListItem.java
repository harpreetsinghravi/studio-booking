package com.example.studiobooking.classes;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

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
        @Schema(types = {"string", "null"}) @Nullable String priceUsd,
        ClassStatus status,
        boolean started,
        Instant promotionCutoff) {}
