package com.example.studiobooking.classes;

/** Contract schema Availability. */
public enum Availability {
    AVAILABLE,
    FULL,
    CANCELLED;

    static Availability of(ClassStatus status, int seatsLeft) {
        if (status == ClassStatus.CANCELLED) {
            return CANCELLED;
        }
        return seatsLeft > 0 ? AVAILABLE : FULL;
    }
}
