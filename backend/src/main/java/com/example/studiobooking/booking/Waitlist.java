package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A customer's own places on waitlists (FR-40 to FR-43). Scoped to the signed-in account: no method takes a customer
 * id. Join and leave take the class lock first and read "now" after it (ADR-001).
 */
@Service
@PreAuthorize("hasRole('CUSTOMER')")
public class Waitlist {

    private final WaitlistEntryRepository entries;
    private final BookingRepository bookings;
    private final ClassLocks locks;
    private final ClassCatalogue catalogue;
    private final SeatRequests requests;
    private final CustomerActivity activity;
    private final TransactionRetry retry;
    private final StudioInfo studio;
    private final Clock clock;

    Waitlist(
            WaitlistEntryRepository entries,
            BookingRepository bookings,
            ClassLocks locks,
            ClassCatalogue catalogue,
            SeatRequests requests,
            CustomerActivity activity,
            TransactionRetry retry,
            StudioInfo studio,
            Clock clock) {
        this.entries = entries;
        this.bookings = bookings;
        this.locks = locks;
        this.catalogue = catalogue;
        this.requests = requests;
        this.activity = activity;
        this.retry = retry;
        this.studio = studio;
        this.clock = clock;
    }

    /** Joins the back of the queue of a full class, before its cut-off (FR-40 to FR-42). */
    public MyWaitlistEntry join(UUID classId) {
        var customerId = CurrentActor.id();
        return retry.execute(() -> joinLocked(classId, customerId));
    }

    /** One of the caller's own entries, whatever its state; anyone else's is 404 (FR-35). */
    @Transactional(readOnly = true)
    public MyWaitlistEntry one(UUID entryId) {
        return view(own(entryId, CurrentActor.id()), clock.instant());
    }

    /** Leaves the queue (FR-43). Leaving again changes nothing (NFR-05). */
    public MyWaitlistEntry leave(UUID entryId) {
        var customerId = CurrentActor.id();
        return retry.execute(() -> leaveLocked(entryId, customerId));
    }

    private MyWaitlistEntry joinLocked(UUID classId, UUID customerId) {
        var seats = locks.lockForSeatChange(classId);
        var now = clock.instant();
        var saved = requests.join(seats, now, new Requester.Self(customerId, bookings, entries, studio.phone()));
        return view(own(Objects.requireNonNull(saved.getId()), customerId), now);
    }

    private MyWaitlistEntry leaveLocked(UUID entryId, UUID customerId) {
        var classId = entries.classIdOfOwn(entryId, customerId).orElseThrow(() -> missing(customerId));
        locks.lockForSeatChange(classId);
        var now = clock.instant();
        var placed = own(entryId, customerId);
        var entry = placed.entry();
        if (entry.getStatus() == WaitlistStatus.LEFT) {
            return view(placed, now);
        }
        if (entry.getStatus() != WaitlistStatus.WAITING) {
            throw new BusinessRuleException("entry-not-waiting", "You’re no longer on this waitlist.");
        }
        entry.end(WaitlistStatus.LEFT, now, customerId);
        return view(new PlacedEntry(entries.saveAndFlush(entry), 0), now);
    }

    private PlacedEntry own(UUID entryId, UUID customerId) {
        return entries.placedOfOwn(entryId, customerId).orElseThrow(() -> missing(customerId));
    }

    /** As in {@link CustomerBookings}: a closure that committed while this waited, or an entry that isn't theirs. */
    private RuntimeException missing(UUID customerId) {
        return activity.contacts(Set.of(customerId)).isEmpty()
                ? new SessionEndedException()
                : WaitlistEntryIds.notFound();
    }

    private MyWaitlistEntry view(PlacedEntry placed, Instant now) {
        var entry = placed.entry();
        @Nullable
        UUID promotedBookingId = entry.getStatus() == WaitlistStatus.PROMOTED
                ? bookings.idOfPromotion(Objects.requireNonNull(entry.getId())).orElse(null)
                : null;
        return BookingViews.waiting(placed, catalogue.reference(entry.getClassId()), promotedBookingId, now);
    }
}
