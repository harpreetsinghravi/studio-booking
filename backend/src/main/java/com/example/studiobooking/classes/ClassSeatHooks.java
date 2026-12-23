package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;

/**
 * The port that breaks the classes ↔ booking cycle (architecture §3): class commands that must change bookings in
 * the same transaction call it, and {@code booking} implements it. A direct call, so the work can't slip past the
 * commit. The caller holds the class lock.
 */
public interface ClassSeatHooks {

    void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor);

    void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor);
}
