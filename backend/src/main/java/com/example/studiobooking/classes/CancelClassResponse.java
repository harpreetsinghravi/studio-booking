package com.example.studiobooking.classes;

import java.util.UUID;

/** Contract {@code CancelClassResponse}: what this call ended; zeros when the class was already Cancelled. */
record CancelClassResponse(UUID classId, ClassStatus status, int cancelledBookings, int cancelledWaitlistEntries) {}
