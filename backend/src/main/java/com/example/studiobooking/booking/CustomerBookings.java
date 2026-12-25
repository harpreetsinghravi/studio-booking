package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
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
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.notifications.Notifications;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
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
    private final StudioInfo studio;
    private final Clock clock;

    CustomerBookings(
            BookingRepository bookings,
            ClassLocks locks,
            ClassCatalogue catalogue,
            CustomerActivity activity,
            Notifications notifications,
            TransactionRetry retry,
            StudioTime studioTime,
            StudioInfo studio,
            Clock clock) {
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.activity = activity;
        this.notifications = notifications;
        this.retry = retry;
        this.studioTime = studioTime;
        this.studio = studio;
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
                .map(found -> BookingViews.mine(found, classInfo, now))
                .orElse(null);
        return new MyClassState(classId, booking, null);
    }

    /** One of the caller's own bookings, whatever its state; anyone else's is 404 (FR-35, AC-20.4). */
    @Transactional(readOnly = true)
    public MyBooking one(UUID bookingId) {
        var booking = own(bookingId, CurrentActor.id());
        return BookingViews.mine(booking, catalogue.reference(booking.getClassId()), clock.instant());
    }

    /**
     * One page of My bookings (FR-33, FR-34). UPCOMING: Confirmed, for a class that has not started, soonest first.
     * PAST: everything else, newest class first. The class starts belong to the {@code classes} module, so the
     * caller's rows are all read, then ordered and cut here: one customer's records of 24 months, in the same three
     * statements whatever their number.
     */
    @Transactional(readOnly = true)
    public PageResponse<MyBookingItem> items(MyItemScope scope, int page, int size) {
        var now = clock.instant();
        var mine = bookings.findByCustomerId(CurrentActor.id());
        var classInfo =
                catalogue.references(mine.stream().map(Booking::getClassId).collect(Collectors.toSet()));
        Comparator<MyBookingItem> soonestFirst =
                Comparator.comparing(MyBookingItem::sortAt).thenComparing(MyBookingItem::id);
        Comparator<MyBookingItem> newestFirst = Comparator.comparing(MyBookingItem::sortAt)
                // Two records of one class: the later booking first.
                .thenComparing(item -> Objects.requireNonNull(item.booking()).bookedAt())
                .thenComparing(MyBookingItem::id)
                .reversed();
        var all = mine.stream()
                .map(booking -> item(booking, Objects.requireNonNull(classInfo.get(booking.getClassId())), now))
                .filter(item -> upcoming(item, now) == (scope == MyItemScope.UPCOMING))
                .sorted(scope == MyItemScope.UPCOMING ? soonestFirst : newestFirst)
                .toList();
        var request = PageRequest.of(page, size);
        var content = all.stream().skip(request.getOffset()).limit(size).toList();
        return PageResponse.of(new PageImpl<>(content, request, all.size()), Function.identity());
    }

    /**
     * Cancels the caller's booking up to its cancel-by time, inclusive (FR-37, FR-38). The cancellation and its email
     * commit together or not at all; a repeat changes nothing and sends nothing (NFR-05).
     */
    public MyBooking cancel(UUID bookingId) {
        var customerId = CurrentActor.id();
        return retry.execute(() -> cancelLocked(bookingId, customerId));
    }

    private MyBooking cancelLocked(UUID bookingId, UUID customerId) {
        var classId = bookings.classIdOfOwn(bookingId, customerId).orElseThrow(BookingIds::notFound);
        locks.lockForSeatChange(classId);
        var now = clock.instant();
        var booking = own(bookingId, customerId);
        var classInfo = catalogue.reference(classId);
        if (booking.getStatus() == BookingStatus.CANCELLED_BY_CUSTOMER) {
            return BookingViews.mine(booking, classInfo, now);
        }
        if (booking.getStatus() != BookingStatus.CONFIRMED) {
            throw new NotConfirmedException();
        }
        if (now.isAfter(booking.getCancelBy())) {
            throw new TooLateToCancelException(studio.phone());
        }
        booking.cancel(BookingStatus.CANCELLED_BY_CUSTOMER, now, customerId);
        var saved = bookings.saveAndFlush(booking);
        var contact = activity.contacts(Set.of(customerId)).get(customerId);
        if (contact == null) {
            throw new SessionEndedException();
        }
        notifications.enqueue(BookingViews.cancellation(contact, classInfo));
        return BookingViews.mine(saved, classInfo, now);
    }

    private Booking own(UUID bookingId, UUID customerId) {
        return bookings.findByIdAndCustomerId(bookingId, customerId).orElseThrow(BookingIds::notFound);
    }

    private static MyBookingItem item(Booking booking, ClassRef classInfo, Instant now) {
        var view = BookingViews.mine(booking, classInfo, now);
        return new MyBookingItem(MyItemKind.BOOKING, view.id(), classInfo, classInfo.startAt(), view, null);
    }

    private static boolean upcoming(MyBookingItem item, Instant now) {
        return Objects.requireNonNull(item.booking()).status() == BookingStatus.CONFIRMED
                && item.sortAt().isAfter(now);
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
        notifications.enqueue(BookingViews.confirmation(contact, classInfo, saved));
        return BookingViews.mine(saved, classInfo, now);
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
}
