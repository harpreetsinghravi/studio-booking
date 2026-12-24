package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassSeatHooks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * What class commands ask of bookings, in their own transaction and under their class lock. The waitlist (3a) fills
 * {@code afterCapacityIncreased} and class cancellation (3b) fills {@code beforeClassCancelled}; no command cancels a
 * class yet, and ck_classes_cancelled_empty would stop one that left Confirmed bookings behind.
 */
@Component
class BookingSeatHooks implements ClassSeatHooks {

    @Override
    public void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        // class cancellation: slice 3b
    }

    @Override
    public void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        // nobody can be waiting yet: slice 3a
    }
}
