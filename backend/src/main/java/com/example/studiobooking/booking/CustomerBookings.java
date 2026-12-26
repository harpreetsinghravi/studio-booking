package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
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
    private final WaitlistEntryRepository entries;
    private final SeatAllocator allocator;
    private final SeatRules rules;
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
            WaitlistEntryRepository entries,
            SeatAllocator allocator,
            SeatRules rules,
            Clock clock) {
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.activity = activity;
        this.notifications = notifications;
        this.retry = retry;
        this.studioTime = studioTime;
        this.studio = studio;
        this.entries = entries;
        this.allocator = allocator;
        this.rules = rules;
        this.clock = clock;
    }

    /**
     * Books one seat for the caller (FR-26 to FR-31). The booking, the activity record and the queued confirmation
     * commit together or not at all.
     */
    public MyBooking book(UUID classId) {
        var customerId = CurrentActor.id();
        // Empty means a free seat was owed to the waitlist and has now gone to it, in a transaction that had to
        // commit whatever the caller is told next. The request is then judged on the class as it is.
        return retry.execute(() -> bookLocked(classId, customerId, true))
                .orElseGet(() -> retry.execute(() -> bookLocked(classId, customerId, false))
                        .orElseThrow());
    }

    /** The caller's Confirmed booking or Waiting entry for this class; 404 if there is no such class (FR-33). */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ) // one snapshot, as in items
    public MyClassState stateFor(UUID classId) {
        var classInfo = catalogue.reference(classId);
        var now = clock.instant();
        var booking = bookings.findByClassIdAndCustomerIdAndStatus(classId, CurrentActor.id(), BookingStatus.CONFIRMED)
                .map(found -> BookingViews.mine(found, classInfo, now))
                .orElse(null);
        // Nobody is booked and waiting for one class (RULE-02), so a booking needs no second look.
        var waiting = booking != null
                ? null
                : entries.placedWaiting(classId, CurrentActor.id())
                        .map(placed -> BookingViews.waiting(placed, classInfo, null, now))
                        .orElse(null);
        return new MyClassState(classId, booking, waiting);
    }

    /** One of the caller's own bookings, whatever its state; anyone else's is 404 (FR-35, AC-20.4). */
    @Transactional(readOnly = true)
    public MyBooking one(UUID bookingId) {
        var booking = own(bookingId, CurrentActor.id());
        return BookingViews.mine(booking, catalogue.reference(booking.getClassId()), clock.instant());
    }

    /**
     * One page of My bookings (FR-33, FR-34). UPCOMING: Confirmed bookings and Waiting entries for classes that have
     * not started, soonest first. PAST: everything else, ended entries included, newest class first. The class starts
     * belong to the {@code classes} module, so the caller's rows are all read, then ordered and cut here: one
     * customer's records of 24 months, in the same statements whatever their number.
     *
     * <p>Bookings and entries are two reads of one snapshot: a promotion that commits between them would otherwise
     * show neither. PostgreSQL raises no serialization failure in a read-only transaction at this level, and no row
     * lock is taken, so there is nothing to retry.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<MyBookingItem> items(MyItemScope scope, int page, int size) {
        var now = clock.instant();
        var customerId = CurrentActor.id();
        var mine = bookings.findByCustomerId(customerId);
        var places = entries.placedByCustomer(customerId);
        var classInfo = catalogue.references(Stream.concat(
                        mine.stream().map(Booking::getClassId),
                        places.stream().map(placed -> placed.entry().getClassId()))
                .collect(Collectors.toSet()));
        Map<UUID, UUID> promotions = mine.stream()
                .filter(booking -> booking.getPromotedFromEntryId() != null)
                .collect(Collectors.toMap(
                        booking -> Objects.requireNonNull(booking.getPromotedFromEntryId()),
                        booking -> Objects.requireNonNull(booking.getId())));
        Comparator<MyBookingItem> soonestFirst =
                Comparator.comparing(MyBookingItem::sortAt).thenComparing(MyBookingItem::id);
        Comparator<MyBookingItem> newestFirst = Comparator.comparing(MyBookingItem::sortAt)
                // Two records of one class: the later one first.
                .thenComparing(CustomerBookings::madeAt)
                .thenComparing(MyBookingItem::id)
                .reversed();
        var all = Stream.concat(
                        mine.stream()
                                .map(booking -> item(
                                        booking, Objects.requireNonNull(classInfo.get(booking.getClassId())), now)),
                        places.stream()
                                .map(placed -> item(
                                        placed,
                                        Objects.requireNonNull(
                                                classInfo.get(placed.entry().getClassId())),
                                        promotions.get(placed.entry().getId()),
                                        now)))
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
        var seats = locks.lockForSeatChange(classId);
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
        var ledger = new SeatLedger(seats);
        ledger.release();
        allocator.fillFromWaitlist(seats, ledger, now);
        var contact = activity.contacts(Set.of(customerId)).get(customerId);
        if (contact == null) {
            throw new SessionEndedException();
        }
        notifications.skipPending(
                Set.of(EmailTemplate.BOOKING_CONFIRMED, EmailTemplate.SEAT_PROMOTED),
                Map.of(BookingViews.BOOKING_ID, bookingId.toString()),
                "BookingCancelled");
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

    private static MyBookingItem item(
            PlacedEntry placed, ClassRef classInfo, @Nullable UUID promotedBookingId, Instant now) {
        var view = BookingViews.waiting(placed, classInfo, promotedBookingId, now);
        return new MyBookingItem(MyItemKind.WAITLIST_ENTRY, view.id(), classInfo, classInfo.startAt(), null, view);
    }

    private static Instant madeAt(MyBookingItem item) {
        var booking = item.booking();
        return booking != null
                ? booking.bookedAt()
                : Objects.requireNonNull(item.waitlistEntry()).joinedAt();
    }

    private static boolean upcoming(MyBookingItem item, Instant now) {
        var booking = item.booking();
        var held = booking != null
                ? booking.status() == BookingStatus.CONFIRMED
                : Objects.requireNonNull(item.waitlistEntry()).status() == WaitlistStatus.WAITING;
        return held && item.sortAt().isAfter(now);
    }

    private Optional<MyBooking> bookLocked(UUID classId, UUID customerId, boolean serveWaitlistFirst) {
        var seats = locks.lockForSeatChange(classId);
        var now = clock.instant();
        rules.requireOpen(seats, now);
        var waitlistOpen = rules.waitlistOpen(seats, now);
        // RULE-07: a direct booking never takes a seat ahead of the queue. Every command that frees a seat fills it,
        // so a free seat beside waiting people is left over from a time without promotion (a release rolled back).
        if (serveWaitlistFirst && waitlistOpen && seats.waitingCount() > 0 && new SeatLedger(seats).free() > 0) {
            allocator.fillFromWaitlist(seats, new SeatLedger(seats), now);
            return Optional.empty();
        }
        bookings.findByClassIdAndCustomerIdAndStatus(classId, customerId, BookingStatus.CONFIRMED)
                .ifPresent(existing -> {
                    throw new AlreadyBookedException(Objects.requireNonNull(existing.getId()));
                });
        var waiting = entries.findByClassIdAndCustomerIdAndStatus(classId, customerId, WaitlistStatus.WAITING);
        if (waiting.isPresent() && waitlistOpen) {
            throw new AlreadyWaitingException(
                    Objects.requireNonNull(waiting.get().getId()));
        }
        if (new SeatLedger(seats).free() < 1) {
            throw new ClassFullException(waitlistOpen);
        }
        // Before the insert (ADR-001 §2): it waits for a closure of this account and refuses a closed one.
        var contact = activity.recordBooking(customerId, now).orElseThrow(SessionEndedException::new);
        // Last of the refusals, and after the account row is locked, so that two requests at the limit are counted
        // one after the other (NFR-12). The refusal rolls the activity record back.
        OwnRequestLimit.secondsToWait(
                        bookings.ownBookingsAfter(customerId, OwnRequestLimit.countedSince(now)), classId, now)
                .ifPresent(seconds -> {
                    SecurityLog.overLimit("booking-limit");
                    throw TooManyOwnRequestsException.booking(seconds, studio.phone());
                });
        // From the cut-off an entry nobody has closed yet holds nothing: booking ends it, without email (FR-26).
        waiting.ifPresent(entry -> {
            entry.end(WaitlistStatus.NOT_PROMOTED, now, customerId);
            entries.saveAndFlush(entry);
        });
        var saved =
                bookings.saveAndFlush(Booking.bySelf(classId, customerId, now, studioTime.cancelBy(seats.startAt())));
        var classInfo = catalogue.reference(classId);
        BookingViews.skipOvertakenByBooking(notifications, classId, customerId);
        notifications.enqueue(BookingViews.confirmation(contact, classInfo, saved));
        return Optional.of(BookingViews.mine(saved, classInfo, now));
    }
}
