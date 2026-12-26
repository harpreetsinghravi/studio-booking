package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassSeatHooks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Component;

/** What class commands ask of bookings, in their own transaction and under their class lock. */
@Component
class BookingSeatHooks implements ClassSeatHooks {

    private final SeatAllocator seats;
    private final BookingRepository bookings;
    private final WaitlistEntryRepository entries;
    private final CustomerActivity activity;
    private final ClassCatalogue catalogue;
    private final Notifications notifications;

    BookingSeatHooks(
            SeatAllocator seats,
            BookingRepository bookings,
            WaitlistEntryRepository entries,
            CustomerActivity activity,
            ClassCatalogue catalogue,
            Notifications notifications) {
        this.seats = seats;
        this.bookings = bookings;
        this.entries = entries;
        this.activity = activity;
        this.catalogue = catalogue;
        this.notifications = notifications;
    }

    /**
     * Ends every Confirmed booking and Waiting entry as Cancelled by studio and tells each customer (FR-63, FR-51).
     * Nobody is promoted. Both are flushed here: the database takes a class as Cancelled only once they are gone.
     */
    @Override
    public void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        var classId = snapshot.classId();
        var held = bookings.findByClassIdAndStatusOrderByBookedAtAscIdAsc(classId, BookingStatus.CONFIRMED);
        var waiting = entries.findByClassIdAndStatusOrderByQueueNo(classId, WaitlistStatus.WAITING, Limit.unlimited());
        held.forEach(booking -> booking.cancel(BookingStatus.CANCELLED_BY_STUDIO, now, actor));
        waiting.forEach(entry -> entry.end(WaitlistStatus.CANCELLED_BY_STUDIO, now, actor));
        bookings.saveAllAndFlush(held);
        entries.saveAllAndFlush(waiting);
        // Not "No seat came free": its reader hears nothing of the cancellation, so it is all they get (FR-50).
        notifications.skipPending(
                Set.of(EmailTemplate.BOOKING_CONFIRMED, EmailTemplate.SEAT_PROMOTED),
                Map.of(BookingViews.CLASS_ID, classId.toString()),
                "ClassCancelled");

        var customerIds = Stream.concat(
                        held.stream().map(Booking::getCustomerId),
                        waiting.stream().map(WaitlistEntry::getCustomerId))
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (customerIds.isEmpty()) {
            return;
        }
        var classInfo = catalogue.reference(classId);
        activity.contacts(customerIds)
                .values()
                .forEach(contact -> notifications.enqueue(BookingViews.classCancelled(contact, classInfo)));
    }

    /** The new seats go to the waitlist first (FR-61, RULE-07). The snapshot holds the new capacity. */
    @Override
    public void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
        seats.fillFromWaitlist(snapshot, new SeatLedger(snapshot), now);
    }
}
