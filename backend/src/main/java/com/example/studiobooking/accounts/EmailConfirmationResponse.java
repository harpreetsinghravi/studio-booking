package com.example.studiobooking.accounts;

/** Contract schema EmailConfirmationResponse. */
record EmailConfirmationResponse(Outcome outcome, Purpose purpose) {

    enum Outcome {
        CONFIRMED,
        ALREADY_CONFIRMED
    }

    /** The contract's two confirmation purposes; CHANGE_EMAIL arrives with the email change (FR-24). */
    enum Purpose {
        CONFIRM_EMAIL,
        CHANGE_EMAIL
    }

    static EmailConfirmationResponse confirmed() {
        return new EmailConfirmationResponse(Outcome.CONFIRMED, Purpose.CONFIRM_EMAIL);
    }

    static EmailConfirmationResponse alreadyConfirmed() {
        return new EmailConfirmationResponse(Outcome.ALREADY_CONFIRMED, Purpose.CONFIRM_EMAIL);
    }
}
