package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassRef;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Everything the booking module holds about one customer: for the data download (FR-82) and for erasing the link to
 * them (FR-84). The caller says whose, and who may ask.
 */
@Component
public class BookingRecords {

    public record Mark(UUID bookingId, String classTitle, Instant classStartAt, AttendanceValue value) {}

    public record Records(List<MyBooking> bookings, List<MyWaitlistEntry> waitlistEntries, List<Mark> marks) {}

    private final BookingRepository bookings;
    private final WaitlistEntryRepository entries;
    private final AttendanceMarks attendance;
    private final ClassCatalogue catalogue;

    BookingRecords(
            BookingRepository bookings,
            WaitlistEntryRepository entries,
            AttendanceMarks attendance,
            ClassCatalogue catalogue) {
        this.bookings = bookings;
        this.entries = entries;
        this.attendance = attendance;
        this.catalogue = catalogue;
    }

    /**
     * The customer's bookings, entries and marks, oldest first, in the same statements whatever their number. A class
     * is given without its teacher's name: the file holds nothing about other people.
     */
    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public Records of(UUID customerId, Instant now) {
        var mine = bookings.findByCustomerId(customerId).stream()
                .sorted(Comparator.comparing(Booking::getBookedAt)
                        .thenComparing(booking -> Objects.requireNonNull(booking.getId())))
                .toList();
        var places = entries.placedByCustomer(customerId).stream()
                .sorted(Comparator.<PlacedEntry, Instant>comparing(
                                placed -> placed.entry().getJoinedAt())
                        .thenComparing(
                                placed -> Objects.requireNonNull(placed.entry().getId())))
                .toList();
        Map<UUID, ClassRef> classes = catalogue
                .references(Stream.concat(
                                mine.stream().map(Booking::getClassId),
                                places.stream().map(placed -> placed.entry().getClassId()))
                        .collect(Collectors.toSet()))
                .values()
                .stream()
                .collect(Collectors.toMap(ClassRef::id, BookingRecords::withoutTeacher));
        var marks = attendance.of(mine.stream()
                .map(booking -> Objects.requireNonNull(booking.getId()))
                .toList());
        Map<UUID, UUID> promotions = mine.stream()
                .filter(booking -> booking.getPromotedFromEntryId() != null)
                .collect(Collectors.toMap(
                        booking -> Objects.requireNonNull(booking.getPromotedFromEntryId()),
                        booking -> Objects.requireNonNull(booking.getId())));
        return new Records(
                mine.stream()
                        .map(booking -> BookingViews.mine(
                                booking,
                                Objects.requireNonNull(classes.get(booking.getClassId())),
                                now,
                                marks.get(booking.getId())))
                        .toList(),
                places.stream()
                        .map(placed -> BookingViews.waiting(
                                placed,
                                Objects.requireNonNull(
                                        classes.get(placed.entry().getClassId())),
                                promotions.get(placed.entry().getId()),
                                now))
                        .toList(),
                mine.stream()
                        .filter(booking -> marks.containsKey(booking.getId()))
                        .map(booking -> {
                            var classInfo = Objects.requireNonNull(classes.get(booking.getClassId()));
                            var id = Objects.requireNonNull(booking.getId());
                            return new Mark(
                                    id, classInfo.title(), classInfo.startAt(), Objects.requireNonNull(marks.get(id)));
                        })
                        .toList());
    }

    /**
     * Removes the link between the customer and every booking and entry, and their id from the "who did it" columns.
     * The rows and their marks stay, so the counts do (FR-84).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void forget(UUID customerId) {
        bookings.forget(customerId);
        entries.forget(customerId);
    }

    private static ClassRef withoutTeacher(ClassRef found) {
        return new ClassRef(
                found.id(), found.title(), found.startAt(), found.endAt(), "", found.status(), found.promotionCutoff());
    }
}
