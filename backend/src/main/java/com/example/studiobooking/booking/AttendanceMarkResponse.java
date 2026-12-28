package com.example.studiobooking.booking;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.UUID;

/** Contract schema AttendanceMark. */
@Schema(name = "AttendanceMark")
public record AttendanceMarkResponse(UUID bookingId, AttendanceValue value, Instant firstMarkedAt, Instant updatedAt) {}
