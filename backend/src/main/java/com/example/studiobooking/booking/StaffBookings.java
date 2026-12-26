package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.util.Map;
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
            Clock clock) {
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.customers = customers;
        this.staff = staff;
        this.notifications = notifications;
        this.retry = retry;
        this.allocator = allocator;
        this.clock = clock;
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
        var seats = locks.lockForSeatChange(classId);
        if (!staff.lockCaller(actor)) {
            throw new AccessDeniedException("The caller is no longer staff");
        }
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
        }
        return BookingViews.staff(saved, contact);
    }

    private @Nullable CustomerContact contactOf(@Nullable UUID customerId) {
        return customerId == null
                ? null
                : customers.contacts(Set.of(customerId)).get(customerId);
    }
}
