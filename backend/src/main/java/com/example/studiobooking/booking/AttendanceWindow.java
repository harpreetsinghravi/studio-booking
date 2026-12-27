package com.example.studiobooking.booking;

import java.time.Instant;

/** Contract schema AttendanceWindow (RULE-12). Marking is {@link Attendance}. */
public record AttendanceWindow(Instant opensAt, Instant closesAt, boolean open) {}
