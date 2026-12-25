package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassSeatSnapshot;

/**
 * The seat arithmetic of one command (ADR-001 §7). The counters are read once, under the class lock, into a
 * {@link ClassSeatSnapshot}; the triggers then change the row behind the command's back, so what the command itself
 * released and added is counted here and never re-read from an entity.
 */
final class SeatLedger {

    private final ClassSeatSnapshot snapshot;
    private int released;
    private int added;

    SeatLedger(ClassSeatSnapshot snapshot) {
        this.snapshot = snapshot;
    }

    /** A Confirmed booking this command moved to a cancelled status. */
    void release() {
        released++;
    }

    /** A Confirmed booking this command inserted. */
    void add() {
        added++;
    }

    /** Free seats of the class as it is now. */
    int free() {
        return free(snapshot.capacity());
    }

    /** Free seats under a capacity this command has just changed (FR-61). */
    int free(int capacity) {
        return Math.max(0, capacity - (snapshot.confirmedCount() - released + added));
    }
}
