package com.example.studiobooking.booking;

/** Contract schema BookingStatus. Only {@code CONFIRMED} can change, and only once. */
public enum BookingStatus {
    CONFIRMED,
    CANCELLED_BY_CUSTOMER,
    CANCELLED_BY_STAFF,
    CANCELLED_BY_STUDIO
}
