package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.NotFoundException;
import java.util.UUID;

/** Booking ids from a path. Anything that is not a whole UUID names no booking: 404, the same as an unknown one. */
final class BookingIds {

    private static final int LENGTH = 36;

    private BookingIds() {}

    static UUID parse(String value) {
        if (value.length() != LENGTH) {
            throw notFound();
        }
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException e) {
            throw notFound();
        }
    }

    /** One answer for "no such booking" and "not yours", with nothing about the booking (AC-20.4, AC-21.4). */
    static NotFoundException notFound() {
        return new NotFoundException("This booking doesn’t exist.");
    }
}
