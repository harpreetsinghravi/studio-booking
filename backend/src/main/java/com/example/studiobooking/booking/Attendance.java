package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.time.StudioTime;
import java.time.Clock;
import java.util.Objects;
import java.util.UUID;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who came (FR-69, FR-70, RULE-12). No class lock: a mark changes no seat. The caller's account is locked first and
 * then the booking row, the order every staff cancellation uses, and "now" is read after both. A booking row that
 * stays locked answers 503 and is not retried (ADR-001 §3).
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class Attendance {

    private final BookingRepository bookings;
    private final AttendanceMarkRepository marks;
    private final ClassCatalogue catalogue;
    private final TeachingStaff staff;
    private final StudioTime studioTime;
    private final Clock clock;

    Attendance(
            BookingRepository bookings,
            AttendanceMarkRepository marks,
            ClassCatalogue catalogue,
            TeachingStaff staff,
            StudioTime studioTime,
            Clock clock) {
        this.bookings = bookings;
        this.marks = marks;
        this.catalogue = catalogue;
        this.staff = staff;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    /** Sets or changes the mark of a Confirmed booking. Of two, the later one stands. */
    @Transactional
    public AttendanceMarkResponse mark(UUID bookingId, AttendanceValue value) {
        var actor = CurrentActor.id();
        if (!staff.lockCaller(actor)) {
            throw new AccessDeniedException("The caller is no longer staff");
        }
        var booking = bookings.lockById(bookingId).orElseThrow(BookingIds::notFound);
        var now = clock.instant();
        if (booking.getStatus() != BookingStatus.CONFIRMED) {
            throw new NotConfirmedException();
        }
        // A class with a Confirmed booking can't be moved, so its start needs no lock.
        var start = catalogue.reference(booking.getClassId()).startAt();
        if (now.isBefore(start)) {
            throw AttendanceWindowException.notOpen(start, studioTime.displayFrom(start, now));
        }
        var end = studioTime.attendanceWindowEnd(start);
        if (now.isAfter(end)) {
            throw AttendanceWindowException.closed(end, studioTime.display(end));
        }
        var mark = marks.findByBookingId(bookingId)
                .map(found -> {
                    found.change(value);
                    return found;
                })
                .orElseGet(() -> AttendanceMark.first(bookingId, value, now, actor));
        var saved = marks.saveAndFlush(mark);
        return new AttendanceMarkResponse(
                bookingId, saved.getValue(), saved.getFirstMarkedAt(), Objects.requireNonNull(saved.getUpdatedAt()));
    }
}
