package com.example.studiobooking.notifications;

/**
 * Email templates. The database CHECK already lists all ten (ADR-005); each enum value is added with the increment
 * that sends it.
 */
public enum EmailTemplate {
    /** Staff invitation and first-admin invitation (FR-73, FR-74). Payload: name, roleLabel, link, validHours. */
    SET_PASSWORD,
    /**
     * The sign-up link of a new customer, to choose a password (FR-09, FR-14). Payload: link, validHours. With
     * changeOf it is the link that confirms a new address instead (FR-24).
     */
    CONFIRM_EMAIL,
    /** A reset link for an Active account (FR-20). Payload: name, link, validMinutes. */
    RESET_PASSWORD,
    /** A seat was booked (FR-46). Payload: name, classTitle, teacherName, startAt, bookedAt, cancelBy. */
    BOOKING_CONFIRMED,
    /** A waitlist entry became a booking (FR-48). Payload: name, classTitle, teacherName, startAt, cancelBy. */
    SEAT_PROMOTED,
    /** A booking was cancelled by the customer or by staff (FR-49). Payload: name, classTitle, teacherName, startAt. */
    BOOKING_CANCELLED,
    /** The waitlist closed without a seat (FR-50). Payload: name, classTitle, teacherName, startAt. */
    WAITLIST_CLOSED,
    /** The studio cancelled the class (FR-51). Payload: name, classTitle, teacherName, startAt. */
    CLASS_CANCELLED,
    /** The account was closed (FR-85). Payload: name. */
    ACCOUNT_CLOSED,
    /** The account will be deleted for inactivity (FR-87). Payload: name, deletionDueAt, accountId. */
    DELETION_WARNING
}
