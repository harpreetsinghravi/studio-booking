package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassSeatHooks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * What class commands ask of bookings, in their own transaction and under their class lock. Class cancellation (3b)
 * fills {@code beforeClassCancelled}; no command cancels a class yet, and ck_classes_cancelled_empty would stop one
 * that left Confirmed bookings or Waiting entries behind.
 */
@Component
class BookingSeatHooks implements ClassSeatHooks {

    private final SeatAllocator seats;

    BookingSeatHooks(SeatAllocator seats) {
        this.seats = seats;
    }

    @Override
    public void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        // class cancellation: slice 3b
    }

    /** The new seats go to the waitlist first (FR-61, RULE-07). The snapshot holds the new capacity. */
    @Override
    public void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        seats.fillFromWaitlist(snapshot, new SeatLedger(snapshot), now);
    }
}
