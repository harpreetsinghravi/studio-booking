package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A customer's own seats. Everything is scoped to the signed-in account: no method takes a customer id (FR-35).
 * Lock order (ADR-001 §2): the class, then the caller's account; "now" is read after the class lock is granted.
 */
@Service
@PreAuthorize("hasRole('CUSTOMER')")
public class CustomerBookings {

    private final BookingRepository bookings;
    private final ClassLocks locks;
    private final ClassCatalogue catalogue;
    private final CustomerActivity activity;
    private final Notifications notifications;
    private final TransactionRetry retry;
    private final StudioTime studioTime;
    private final Clock clock;

    CustomerBookings(
            BookingRepository bookings,
            ClassLocks locks,
            ClassCatalogue catalogue,
            CustomerActivity activity,
            Notifications notifications,
            TransactionRetry retry,
            StudioTime studioTime,
            Clock clock) {
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.activity = activity;
        this.notifications = notifications;
        this.retry = retry;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    /**
     * Books one seat for the caller (FR-26 to FR-31). The booking, the activity record and the queued confirmation
     * commit together or not at all.
     */
    public MyBooking book(UUID classId) {
        var customerId = CurrentActor.id();
        return retry.execute(() -> bookLocked(classId, customerId));
    }

    /** The caller's Confirmed booking for this class, if any; 404 if there is no such class (FR-33). */
    @Transactional(readOnly = true)
    public MyClassState stateFor(UUID classId) {
        var classInfo = catalogue.reference(classId);
        var now = clock.instant();
        var booking = bookings.findByClassIdAndCustomerIdAndStatus(classId, CurrentActor.id(), BookingStatus.CONFIRMED)
                .map(found -> view(found, classInfo, now))
                .orElse(null);
        return new MyClassState(classId, booking, null);
    }

    private MyBooking bookLocked(UUID classId, UUID customerId) {
        var seats = locks.lockForSeatChange(classId);
        var now = clock.instant();
        requireOpen(seats, now);
        bookings.findByClassIdAndCustomerIdAndStatus(classId, customerId, BookingStatus.CONFIRMED)
                .ifPresent(existing -> {
                    throw new AlreadyBookedException(Objects.requireNonNull(existing.getId()));
                });
        if (new SeatLedger(seats).free() < 1) {
            throw new ClassFullException(waitlistOpen(seats, now));
        }
        // Before the insert (ADR-001 §2): it waits for a closure of this account and refuses a closed one.
        var contact = activity.recordBooking(customerId, now).orElseThrow(SessionEndedException::new);
        var saved =
                bookings.saveAndFlush(Booking.bySelf(classId, customerId, now, studioTime.cancelBy(seats.startAt())));
        var classInfo = catalogue.reference(classId);
        notifications.enqueue(confirmation(contact, classInfo, saved));
        return view(saved, classInfo, now);
    }

    private static void requireOpen(ClassSeatSnapshot seats, Instant now) {
        if (seats.status() == ClassStatus.CANCELLED) {
            throw new BusinessRuleException("class-cancelled", "This class has been cancelled.");
        }
        if (!now.isBefore(seats.startAt())) {
            throw new BusinessRuleException("class-started", "This class has already started.");
        }
    }

    private boolean waitlistOpen(ClassSeatSnapshot seats, Instant now) {
        return seats.waitlistClosedAt() == null && now.isBefore(studioTime.promotionCutoff(seats.startAt()));
    }

    private static EmailRequest confirmation(CustomerContact contact, ClassRef classInfo, Booking booking) {
        return new EmailRequest(
                EmailTemplate.BOOKING_CONFIRMED,
                contact.email(),
                Map.of(
                        "name", contact.name(),
                        "classTitle", classInfo.title(),
                        "teacherName", classInfo.teacherName(),
                        "startAt", classInfo.startAt().toString(),
                        "bookedAt", booking.getBookedAt().toString(),
                        "cancelBy", booking.getCancelBy().toString()));
    }

    private static MyBooking view(Booking booking, ClassRef classInfo, Instant now) {
        return new MyBooking(
                Objects.requireNonNull(booking.getId()),
                classInfo,
                booking.getStatus(),
                booking.getSource(),
                booking.getBookedAt(),
                booking.getCancelBy(),
                // Cancelling at exactly the cancel-by time is allowed (RULE-04).
                booking.getStatus() == BookingStatus.CONFIRMED && !now.isAfter(booking.getCancelBy()),
                booking.getCancelledAt(),
                null);
    }
}
