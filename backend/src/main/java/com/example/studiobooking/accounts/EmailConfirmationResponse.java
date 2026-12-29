package com.example.studiobooking.accounts;

/** Contract schema EmailConfirmationResponse: only an email change is confirmed this way. */
record EmailConfirmationResponse(Outcome outcome, Purpose purpose) {

    enum Outcome {
        CONFIRMED
    }

    enum Purpose {
        CHANGE_EMAIL
    }

    static EmailConfirmationResponse changed() {
        return new EmailConfirmationResponse(Outcome.CONFIRMED, Purpose.CHANGE_EMAIL);
    }
}
