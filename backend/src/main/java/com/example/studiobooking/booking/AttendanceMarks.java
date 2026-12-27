package com.example.studiobooking.booking;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** The marks of many bookings, in one statement, for rosters and My bookings. */
@Component
class AttendanceMarks {

    private final AttendanceMarkRepository marks;

    AttendanceMarks(AttendanceMarkRepository marks) {
        this.marks = marks;
    }

    /** By booking id; an unmarked booking is left out. */
    Map<UUID, AttendanceValue> of(Collection<UUID> bookingIds) {
        if (bookingIds.isEmpty()) {
            return Map.of();
        }
        return marks.findByBookingIdIn(bookingIds).stream()
                .collect(Collectors.toMap(AttendanceMark::getBookingId, AttendanceMark::getValue));
    }
}
