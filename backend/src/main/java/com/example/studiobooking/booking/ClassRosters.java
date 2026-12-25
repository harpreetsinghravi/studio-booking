package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassManagementService;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.time.StudioTime;
import java.time.Clock;
import java.util.Objects;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who is booked on a class (FR-67). One of the only places staff see customers' personal data (FR-90): one class at a
 * time, its Confirmed bookings only, never a list of customers. The same five statements for 1 seat or 30.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class ClassRosters {

    private final BookingRepository bookings;
    private final ClassManagementService classes;
    private final CustomerActivity customers;
    private final StudioTime studioTime;
    private final Clock clock;

    ClassRosters(
            BookingRepository bookings,
            ClassManagementService classes,
            CustomerActivity customers,
            StudioTime studioTime,
            Clock clock) {
        this.bookings = bookings;
        this.classes = classes;
        this.customers = customers;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Roster of(UUID classId) {
        var now = clock.instant();
        var classInfo = classes.listItem(classId, now);
        var confirmed = bookings.findByClassIdAndStatusOrderByBookedAtAscIdAsc(classId, BookingStatus.CONFIRMED);
        var contacts = customers.contacts(confirmed.stream()
                .map(Booking::getCustomerId)
                .filter(Objects::nonNull)
                .toList());
        var rows = confirmed.stream()
                .map(booking -> new RosterBooking(
                        Objects.requireNonNull(booking.getId()),
                        booking.getCustomerId() == null ? null : contacts.get(booking.getCustomerId()),
                        booking.getBookedAt(),
                        booking.getSource(),
                        null))
                .toList();
        var opens = classInfo.startAt();
        var closes = studioTime.attendanceWindowEnd(opens);
        var open = classInfo.status() == ClassStatus.SCHEDULED && !now.isBefore(opens) && !now.isAfter(closes);
        return new Roster(classInfo, rows, new AttendanceWindow(opens, closes, open));
    }
}
