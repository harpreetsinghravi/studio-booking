package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SortedSet;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Gives up everything a customer holds that is still ahead, when their account is closed (FR-83, ADR-006). Lock order
 * (ADR-001 §2): {@link #lockHeldClasses}, then the caller locks the account, then {@link #release}. The caller runs
 * all of it in one transaction that may be rerun.
 */
@Component
public class SeatReleases {

    /** The classes as locked, in the order their locks were taken. */
    public record LockedClasses(Map<UUID, ClassSeatSnapshot> seats) {}

    private final BookingRepository bookings;
    private final WaitlistEntryRepository entries;
    private final ClassLocks locks;
    private final ClassCatalogue catalogue;
    private final SeatAllocator allocator;
    private final Notifications notifications;

    SeatReleases(
            BookingRepository bookings,
            WaitlistEntryRepository entries,
            ClassLocks locks,
            ClassCatalogue catalogue,
            SeatAllocator allocator,
            Notifications notifications) {
        this.bookings = bookings;
        this.entries = entries;
        this.locks = locks;
        this.catalogue = catalogue;
        this.allocator = allocator;
        this.notifications = notifications;
    }

    /** Locks, in id order, the classes where the customer holds a seat ahead of {@code asOf} or a waiting place. */
    @Transactional(propagation = Propagation.MANDATORY)
    public LockedClasses lockHeldClasses(UUID customerId, Instant asOf) {
        var locked = new LinkedHashMap<UUID, ClassSeatSnapshot>();
        for (var classId : held(customerId, asOf)) {
            locked.put(classId, locks.lockForSeatChange(classId));
        }
        return new LockedClasses(locked);
    }

    /**
     * Cancels the Confirmed bookings of classes that start after {@code asOf}, whatever their cancel-by time, and ends
     * every Waiting entry as Left; each freed seat goes to the longest waiting. No email to the customer. Call it with
     * the account locked, so that the customer can gain nothing more.
     *
     * @param asOf when the account was closed: what is ahead is judged by it
     * @param now the time after the locks, by which the waitlists are served
     * @throws CannotAcquireLockException when the customer gained a class between the class locks and the account
     *     lock: the whole command is run again (ADR-006)
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void release(UUID customerId, LockedClasses locked, Instant asOf, Instant now) {
        var needed = held(customerId, asOf);
        if (!locked.seats().keySet().containsAll(needed)) {
            throw new CannotAcquireLockException("The classes of this account changed while they were being locked");
        }
        // Every place first, so that no seat freed below can go to the person who is leaving.
        List<WaitlistEntry> waiting = entries.findByCustomerIdAndStatus(customerId, WaitlistStatus.WAITING);
        waiting.forEach(entry -> entry.end(WaitlistStatus.LEFT, asOf, customerId));
        entries.saveAllAndFlush(waiting);
        var ahead = bookings.findByCustomerIdAndStatus(customerId, BookingStatus.CONFIRMED).stream()
                .filter(booking -> needed.contains(booking.getClassId()))
                .filter(booking ->
                        locked.seats().get(booking.getClassId()).startAt().isAfter(asOf))
                .sorted(Comparator.comparing(booking -> booking.getClassId().toString()))
                .toList();
        for (var booking : ahead) {
            booking.cancel(BookingStatus.CANCELLED_BY_CUSTOMER, asOf, customerId);
            bookings.saveAndFlush(booking);
            notifications.skipPending(
                    Set.of(EmailTemplate.BOOKING_CONFIRMED, EmailTemplate.SEAT_PROMOTED),
                    Map.of(
                            BookingViews.BOOKING_ID,
                            Objects.requireNonNull(booking.getId()).toString()),
                    "BookingCancelled");
            var seats = locked.seats().get(booking.getClassId());
            var ledger = new SeatLedger(seats);
            ledger.release();
            allocator.fillFromWaitlist(seats, ledger, now);
        }
    }

    /** Ids in one order for everybody (the database's), so that two closures can't lock in a circle. */
    private SortedSet<UUID> held(UUID customerId, Instant asOf) {
        var classes = new TreeSet<UUID>(Comparator.comparing(UUID::toString));
        classes.addAll(catalogue.startingAfter(bookings.confirmedClassIds(customerId), asOf));
        classes.addAll(entries.waitingClassIds(customerId));
        return classes;
    }
}
