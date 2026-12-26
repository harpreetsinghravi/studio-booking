package com.example.studiobooking.booking;

import org.jspecify.annotations.Nullable;

/**
 * An entry with the number of Waiting entries of its class up to and including it, both read by one statement, so
 * that a Waiting entry and its position are of the same moment. The number means nothing once the entry has ended.
 */
record PlacedEntry(WaitlistEntry entry, long upToHere) {

    @Nullable
    Integer position() {
        return entry.getStatus() == WaitlistStatus.WAITING ? Math.toIntExact(upToHere) : null;
    }
}
