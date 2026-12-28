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
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who is booked on a class, or was when it was cancelled (FR-67). One of the only places staff see customers' personal
 * data (FR-90): one class at a time, never a list of customers. The same statements for 1 seat or 30.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class ClassRosters {

    private final BookingRepository bookings;
    private final ClassManagementService classes;
    private final CustomerActivity customers;
    private final AttendanceMarks attendance;
    private final StudioTime studioTime;
    private final Clock clock;

    ClassRosters(
            BookingRepository bookings,
            ClassManagementService classes,
            CustomerActivity customers,
            AttendanceMarks attendance,
            StudioTime studioTime,
            Clock clock) {
        this.bookings = bookings;
        this.classes = classes;
        this.customers = customers;
        this.attendance = attendance;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ) // one snapshot: a class being cancelled
    public Roster of(UUID classId) {
        var now = clock.instant();
        var classInfo = classes.listItem(classId, now);
        // A cancelled class lists those whose booking ended with it, so that staff can call them (AC-31.5). Whoever
        // had cancelled before has another status and is left out.
        var held = classInfo.status() == ClassStatus.CANCELLED
                ? BookingStatus.CANCELLED_BY_STUDIO
                : BookingStatus.CONFIRMED;
        var listed = bookings.findByClassIdAndStatusOrderByBookedAtAscIdAsc(classId, held);
        var contacts = customers.contacts(listed.stream()
                .map(Booking::getCustomerId)
                .filter(Objects::nonNull)
                .toList());
        var marks = attendance.of(listed.stream()
                .map(booking -> Objects.requireNonNull(booking.getId()))
                .toList());
        var rows = listed.stream()
                .map(booking -> new RosterBooking(
                        Objects.requireNonNull(booking.getId()),
                        booking.getCustomerId() == null ? null : contacts.get(booking.getCustomerId()),
                        booking.getBookedAt(),
                        booking.getSource(),
                        marks.get(booking.getId())))
                .toList();
        var opens = classInfo.startAt();
        var closes = studioTime.attendanceWindowEnd(opens);
        var open = classInfo.status() == ClassStatus.SCHEDULED && !now.isBefore(opens) && !now.isAfter(closes);
        return new Roster(classInfo, rows, new AttendanceWindow(opens, closes, open));
    }
}
