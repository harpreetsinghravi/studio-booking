package com.example.studiobooking.booking;

import java.time.Instant;

/** Contract schema AttendanceWindow (RULE-12). Marking itself comes with slice 3c. */
public record AttendanceWindow(Instant opensAt, Instant closesAt, boolean open) {}
