package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.SecurityLog;
import java.time.Instant;
import java.util.UUID;

/**
 * Who asks for a seat or a place, and what differs with it (FR-72): the wording of a refusal, what is stored about who
 * asked, and the limits, which hold for a customer's own requests only (NFR-12). The rules themselves are in
 * {@link SeatRequests} and are the same for both.
 */
interface Requester {

    UUID customerId();

    BookingSource bookingSource();

    WaitlistSource waitlistSource();

    /** The account that acts: the customer, or the member of staff. */
    UUID actor();

    AlreadyBookedException alreadyBooked(UUID existingId);

    AlreadyWaitingException alreadyWaiting(UUID existingId);

    /** The account is not one that may hold a seat. */
    RuntimeException notActive();

    /** Refuses a booking over the limit. Called under the account lock. */
    default void requireWithinBookingLimit(UUID classId, Instant now) {}

    default void requireWithinJoinLimit(UUID classId, Instant now) {}

    /** The signed-in customer, for their own seat. */
    record Self(UUID customerId, BookingRepository bookings, WaitlistEntryRepository entries, String studioPhone)
            implements Requester {

        @Override
        public BookingSource bookingSource() {
            return BookingSource.SELF;
        }

        @Override
        public WaitlistSource waitlistSource() {
            return WaitlistSource.SELF;
        }

        @Override
        public UUID actor() {
            return customerId;
        }

        @Override
        public AlreadyBookedException alreadyBooked(UUID existingId) {
            return new AlreadyBookedException("You’re already booked for this class.", existingId);
        }

        @Override
        public AlreadyWaitingException alreadyWaiting(UUID existingId) {
            return new AlreadyWaitingException("You’re already on the waitlist for this class.", existingId);
        }

        @Override
        public RuntimeException notActive() {
            return new SessionEndedException();
        }

        @Override
        public void requireWithinBookingLimit(UUID classId, Instant now) {
            OwnRequestLimit.secondsToWait(
                            bookings.ownBookingsAfter(customerId, OwnRequestLimit.countedSince(now)), classId, now)
                    .ifPresent(seconds -> {
                        SecurityLog.overLimit("booking-limit");
                        throw TooManyOwnRequestsException.booking(seconds, studioPhone);
                    });
        }

        @Override
        public void requireWithinJoinLimit(UUID classId, Instant now) {
            OwnRequestLimit.secondsToWait(
                            entries.ownJoinsAfter(customerId, OwnRequestLimit.countedSince(now)), classId, now)
                    .ifPresent(seconds -> {
                        SecurityLog.overLimit("waitlist-join-limit");
                        throw TooManyOwnRequestsException.joining(seconds, studioPhone);
                    });
        }
    }

    /**
     * A member of staff, for a customer they picked.
     *
     * @param customerName for the refusals; empty when there is no such customer, who then has nothing to refuse
     */
    record Staff(UUID customerId, String customerName, UUID actor) implements Requester {

        @Override
        public BookingSource bookingSource() {
            return BookingSource.STAFF;
        }

        @Override
        public WaitlistSource waitlistSource() {
            return WaitlistSource.STAFF;
        }

        @Override
        public AlreadyBookedException alreadyBooked(UUID existingId) {
            return new AlreadyBookedException(customerName + " is already booked for this class.", existingId);
        }

        @Override
        public AlreadyWaitingException alreadyWaiting(UUID existingId) {
            return new AlreadyWaitingException(
                    customerName + " is already on the waitlist for this class.", existingId);
        }

        @Override
        public RuntimeException notActive() {
            return new BusinessRuleException(
                    "customer-not-active", "This customer can’t be booked. Their account isn’t active.");
        }

        /** The name is personal data (NFR-16). */
        @Override
        public String toString() {
            return "Staff requester";
        }
    }
}
