package com.example.studiobooking.booking;

import java.time.Instant;
import java.util.UUID;

/** One booking or waitlist join a customer made themselves, as far as the limits of NFR-12 look at it. */
record OwnRequest(UUID classId, Instant at) {}
