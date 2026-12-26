package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;

/** Contract schema ClassRef: the class a booking is for. {@code promotionCutoff} is when its waitlist closes. */
public record ClassRef(
        UUID id,
        String title,
        Instant startAt,
        Instant endAt,
        String teacherName,
        ClassStatus status,
        Instant promotionCutoff) {}
