package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

/**
 * What staff do to a customer's booking. Lock order (ADR-001 §2): the class, then the caller's account; "now" is read
 * after both are granted.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class StaffBookings {

    private final BookingRepository bookings;
    private final ClassLocks locks;
    private final ClassCatalogue catalogue;
    private final CustomerActivity customers;
    private final TeachingStaff staff;
    private final Notifications notifications;
    private final TransactionRetry retry;
    private final SeatAllocator allocator;
    private final SeatRequests requests;
    private final WaitlistEntryRepository entries;
    private final Clock clock;

    StaffBookings(
            BookingRepository bookings,
            ClassLocks locks,
            ClassCatalogue catalogue,
            CustomerActivity customers,
            TeachingStaff staff,
            Notifications notifications,
            TransactionRetry retry,
            SeatAllocator allocator,
            SeatRequests requests,
            WaitlistEntryRepository entries,
            Clock clock) {
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.customers = customers;
        this.staff = staff;
        this.notifications = notifications;
        this.retry = retry;
        this.allocator = allocator;
        this.requests = requests;
        this.entries = entries;
        this.clock = clock;
    }

    /**
     * Books a seat for a customer (FR-72): the class lock and the rules of their own booking, without their limits
     * (NFR-12), and the same confirmation (RULE-16). Who did it is stored and goes to the security log, by id.
     */
    public StaffBooking book(UUID classId, UUID customerId) {
        var actor = CurrentActor.id();
        return retry.execute(() -> bookLocked(classId, customerId, actor, true))
                .orElseGet(() -> retry.execute(() -> bookLocked(classId, customerId, actor, false))
                        .orElseThrow());
    }

    /** Adds a customer to the waitlist of a full class (FR-72), by the rules of joining. */
    public RosterWaitlistEntry addToWaitlist(UUID classId, UUID customerId) {
        var actor = CurrentActor.id();
        return retry.execute(() -> joinLocked(classId, customerId, actor));
    }

    private Optional<StaffBooking> bookLocked(UUID classId, UUID customerId, UUID actor, boolean serveWaitlistFirst) {
        var seats = lockClassThenCaller(classId, actor);
        var now = clock.instant();
        return requests.book(seats, now, requester(customerId, actor), serveWaitlistFirst)
                .map(booked -> {
                    SecurityLog.changed("booked-for-customer", actor, customerId);
                    return BookingViews.staff(booked.booking(), booked.customer());
                });
    }

    private RosterWaitlistEntry joinLocked(UUID classId, UUID customerId, UUID actor) {
        var seats = lockClassThenCaller(classId, actor);
        var now = clock.instant();
        var saved = requests.join(seats, now, requester(customerId, actor));
        var id = Objects.requireNonNull(saved.getId());
        // The position is counted by the database: the queue number is not loaded back after the insert.
        var placed = entries.placedOfOwn(id, customerId).orElseThrow();
        SecurityLog.changed("waitlisted-for-customer", actor, customerId);
        return new RosterWaitlistEntry(
                id,
                Objects.requireNonNull(placed.position()),
                contactOf(customerId),
                saved.getJoinedAt(),
                saved.getSource());
    }

    private ClassSeatSnapshot lockClassThenCaller(UUID classId, UUID actor) {
        var seats = locks.lockForSeatChange(classId);
        if (!staff.lockCaller(actor)) {
            throw new AccessDeniedException("The caller is no longer staff");
        }
        return seats;
    }

    private Requester.Staff requester(UUID customerId, UUID actor) {
        var contact = contactOf(customerId);
        return new Requester.Staff(customerId, contact == null ? "" : contact.name(), actor);
    }

    /**
     * Cancels for a customer until the class starts (FR-39, RULE-05); the seat goes to the waitlist (FR-44). A repeat
     * changes nothing and sends nothing.
     */
    public StaffBooking cancel(UUID bookingId) {
        var actor = CurrentActor.id();
        return retry.execute(() -> cancelLocked(bookingId, actor));
    }

    private StaffBooking cancelLocked(UUID bookingId, UUID actor) {
        var classId = bookings.classIdOf(bookingId).orElseThrow(BookingIds::notFound);
        var seats = lockClassThenCaller(classId, actor);
        var now = clock.instant();
        var booking = bookings.findById(bookingId).orElseThrow(BookingIds::notFound);
        var contact = contactOf(booking.getCustomerId());
        if (booking.getStatus() == BookingStatus.CANCELLED_BY_STAFF) {
            return BookingViews.staff(booking, contact);
        }
        if (booking.getStatus() != BookingStatus.CONFIRMED) {
            throw new NotConfirmedException();
        }
        if (!now.isBefore(seats.startAt())) {
            throw new BusinessRuleException("class-started", "This class has already started.");
        }
        booking.cancel(BookingStatus.CANCELLED_BY_STAFF, now, actor);
        var saved = bookings.saveAndFlush(booking);
        var ledger = new SeatLedger(seats);
        ledger.release();
        allocator.fillFromWaitlist(seats, ledger, now);
        notifications.skipPending(
                Set.of(EmailTemplate.BOOKING_CONFIRMED, EmailTemplate.SEAT_PROMOTED),
                Map.of(BookingViews.BOOKING_ID, bookingId.toString()),
                "BookingCancelled");
        if (contact != null) {
            notifications.enqueue(BookingViews.cancellation(contact, catalogue.reference(classId)));
            SecurityLog.changed("cancelled-for-customer", actor, contact.id());
        }
        return BookingViews.staff(saved, contact);
    }

    private @Nullable CustomerContact contactOf(@Nullable UUID customerId) {
        return customerId == null
                ? null
                : customers.contacts(Set.of(customerId)).get(customerId);
    }
}
