package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.BusinessRuleException;

/** A cancellation of a booking that somebody else's action has already ended. */
class NotConfirmedException extends BusinessRuleException {

    NotConfirmedException() {
        super("booking-not-confirmed", "This booking has already been cancelled.");
    }
}
