package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Gives free seats to the longest waiting (FR-44, RULE-07), inside the command that freed them and under its class
 * lock, so nobody else ever sees the seat free (ADR-001 §7). The promotion email is queued in the same transaction:
 * it exists only if the promotion commits, and a mail server that fails cannot undo it.
 */
@Component
class SeatAllocator {

    private final WaitlistEntryRepository entries;
    private final BookingRepository bookings;
    private final CustomerActivity activity;
    private final ClassCatalogue catalogue;
    private final Notifications notifications;
    private final SeatRules rules;
    private final StudioTime studioTime;

    SeatAllocator(
            WaitlistEntryRepository entries,
            BookingRepository bookings,
            CustomerActivity activity,
            ClassCatalogue catalogue,
            Notifications notifications,
            SeatRules rules,
            StudioTime studioTime) {
        this.entries = entries;
        this.bookings = bookings;
        this.activity = activity;
        this.catalogue = catalogue;
        this.notifications = notifications;
        this.rules = rules;
        this.studioTime = studioTime;
    }

    /**
     * Promotes until no seat is free or nobody is waiting. At or after the cut-off it does nothing (RULE-08).
     *
     * @param seats as locked, with the capacity the class has now
     * @param ledger what this command has released and added so far
     * @param now the command's time, read after the lock
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void fillFromWaitlist(ClassSeatSnapshot seats, SeatLedger ledger, Instant now) {
        if (seats.waitingCount() == 0 || seats.status() != ClassStatus.SCHEDULED || !rules.waitlistOpen(seats, now)) {
            return;
        }
        ClassRef classInfo = null;
        while (ledger.free() > 0) {
            var next = entries.findByClassIdAndStatusOrderByQueueNo(
                    seats.classId(), WaitlistStatus.WAITING, Limit.of(ledger.free()));
            if (next.isEmpty()) {
                return;
            }
            lockInIdOrder(next);
            for (var entry : next) {
                var customerId = entry.getCustomerId();
                // The account row before the insert (ADR-001 §2): it waits for a closure and refuses a closed one.
                var contact = customerId == null
                        ? Optional.<CustomerContact>empty()
                        : activity.recordBooking(customerId, now);
                if (customerId == null || contact.isEmpty()) {
                    // No account that may hold a seat: the entry can't be served and must not block the queue.
                    entry.end(WaitlistStatus.LEFT, now, CurrentActor.SYSTEM);
                    entries.saveAndFlush(entry);
                    continue;
                }
                // Flushed before the insert: the database refuses a booking while the entry is Waiting.
                entry.end(WaitlistStatus.PROMOTED, now, CurrentActor.id());
                entries.saveAndFlush(entry);
                var booking = bookings.saveAndFlush(Booking.byPromotion(
                        seats.classId(),
                        customerId,
                        now,
                        studioTime.cancelByForPromotion(seats.startAt(), now),
                        Objects.requireNonNull(entry.getId())));
                ledger.add();
                if (classInfo == null) {
                    classInfo = catalogue.reference(seats.classId());
                }
                BookingViews.skipOvertakenByBooking(notifications, seats.classId(), customerId);
                notifications.enqueue(BookingViews.promotion(contact.get(), classInfo, booking));
            }
        }
    }

    /**
     * Takes the account rows of the people about to be promoted in id order, before the first of them is served in
     * queue order. Two commands that each promote the same people, queued the other way round in another class, then
     * wait for each other instead of deadlocking. One account needs no order.
     */
    private void lockInIdOrder(List<WaitlistEntry> next) {
        var customerIds = next.stream()
                .map(WaitlistEntry::getCustomerId)
                .filter(Objects::nonNull)
                .toList();
        if (customerIds.size() > 1) {
            activity.lockActiveCustomers(customerIds);
        }
    }
}
