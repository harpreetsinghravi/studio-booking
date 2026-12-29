package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Booking a seat and joining a waitlist (FR-26 to FR-31, FR-40 to FR-42), for the customer's own requests and for
 * staff's (FR-72) alike. The caller holds the class lock and has read "now" after it (ADR-001).
 */
@Component
class SeatRequests {

    private final BookingRepository bookings;
    private final WaitlistEntryRepository entries;
    private final CustomerActivity activity;
    private final ClassCatalogue catalogue;
    private final Notifications notifications;
    private final SeatAllocator allocator;
    private final SeatRules rules;
    private final StudioTime studioTime;

    SeatRequests(
            BookingRepository bookings,
            WaitlistEntryRepository entries,
            CustomerActivity activity,
            ClassCatalogue catalogue,
            Notifications notifications,
            SeatAllocator allocator,
            SeatRules rules,
            StudioTime studioTime) {
        this.bookings = bookings;
        this.entries = entries;
        this.activity = activity;
        this.catalogue = catalogue;
        this.notifications = notifications;
        this.allocator = allocator;
        this.rules = rules;
        this.studioTime = studioTime;
    }

    /** A stored booking, with whom it was made for and the class. */
    record Booked(Booking booking, CustomerContact customer, ClassRef classInfo) {}

    /**
     * Books one seat. The booking, the activity record and the queued confirmation commit together or not at all.
     *
     * @return empty when a free seat was owed to the waitlist and has now gone to it: the caller commits that and asks
     *     again with {@code serveWaitlistFirst} false
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<Booked> book(
            ClassSeatSnapshot seats, Instant now, Requester requester, boolean serveWaitlistFirst) {
        var classId = seats.classId();
        var customerId = requester.customerId();
        rules.requireOpen(seats, now);
        var waitlistOpen = rules.waitlistOpen(seats, now);
        // RULE-07: a direct booking never takes a seat ahead of the queue. Every command that frees a seat fills it,
        // so a free seat beside waiting people is left over from a time without promotion (a release rolled back).
        if (serveWaitlistFirst && waitlistOpen && seats.waitingCount() > 0 && new SeatLedger(seats).free() > 0) {
            allocator.fillFromWaitlist(seats, new SeatLedger(seats), now);
            return Optional.empty();
        }
        // Before any refusal about seats: a request that waited behind the closure of this account is told that the
        // account is gone, not what the class holds. After the promotion above, whose account locks are in id order.
        requireActive(requester);
        bookings.findByClassIdAndCustomerIdAndStatus(classId, customerId, BookingStatus.CONFIRMED)
                .ifPresent(existing -> {
                    throw requester.alreadyBooked(Objects.requireNonNull(existing.getId()));
                });
        var waiting = entries.findByClassIdAndCustomerIdAndStatus(classId, customerId, WaitlistStatus.WAITING);
        if (waiting.isPresent() && waitlistOpen) {
            throw requester.alreadyWaiting(Objects.requireNonNull(waiting.get().getId()));
        }
        if (new SeatLedger(seats).free() < 1) {
            throw new ClassFullException(waitlistOpen);
        }
        // Before the insert (ADR-001 §2): it waits for a closure of this account and refuses a closed one.
        var contact = activity.recordBooking(customerId, now).orElseThrow(requester::notActive);
        // Last of the refusals, and after the account row is locked, so that two requests at the limit are counted
        // one after the other (NFR-12). The refusal rolls the activity record back.
        requester.requireWithinBookingLimit(classId, now);
        // From the cut-off an entry nobody has closed yet holds nothing: booking ends it, without email (FR-26).
        waiting.ifPresent(entry -> {
            entry.end(WaitlistStatus.NOT_PROMOTED, now, requester.actor());
            entries.saveAndFlush(entry);
        });
        var saved = bookings.saveAndFlush(
                Booking.of(requester.bookingSource(), classId, customerId, now, studioTime.cancelBy(seats.startAt())));
        var classInfo = catalogue.reference(classId);
        BookingViews.skipOvertakenByBooking(notifications, classId, customerId);
        notifications.enqueue(BookingViews.confirmation(contact, classInfo, saved));
        return Optional.of(new Booked(saved, contact, classInfo));
    }

    /** Puts the customer at the back of the queue of a full class, before its cut-off. */
    @Transactional(propagation = Propagation.MANDATORY)
    public WaitlistEntry join(ClassSeatSnapshot seats, Instant now, Requester requester) {
        var classId = seats.classId();
        var customerId = requester.customerId();
        rules.requireOpen(seats, now);
        requireActive(requester);
        bookings.findByClassIdAndCustomerIdAndStatus(classId, customerId, BookingStatus.CONFIRMED)
                .ifPresent(existing -> {
                    throw requester.alreadyBooked(Objects.requireNonNull(existing.getId()));
                });
        if (!rules.waitlistOpen(seats, now)) {
            throw new BusinessRuleException("waitlist-closed", "The waitlist for this class has closed.");
        }
        entries.findByClassIdAndCustomerIdAndStatus(classId, customerId, WaitlistStatus.WAITING)
                .ifPresent(existing -> {
                    throw requester.alreadyWaiting(Objects.requireNonNull(existing.getId()));
                });
        if (new SeatLedger(seats).free() > 0) {
            throw new ConflictException("seats-available", "A seat is free now. Book it instead.");
        }
        // Last of the refusals, and under the account lock, as for bookings (NFR-12).
        requester.requireWithinJoinLimit(classId, now);
        return entries.saveAndFlush(WaitlistEntry.of(requester.waitlistSource(), classId, customerId, now));
    }

    /** Holds the account's row to the end of the command (ADR-001 §2): a closure waits, and a closed one is refused. */
    private void requireActive(Requester requester) {
        if (!activity.lockActiveCustomer(requester.customerId())) {
            throw requester.notActive();
        }
    }
}
