package com.example.studiobooking.booking;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface AttendanceMarkRepository extends JpaRepository<AttendanceMark, UUID> {

    /** Served by uq_attendance_marks_booking_id, as is the one below. */
    Optional<AttendanceMark> findByBookingId(UUID bookingId);

    List<AttendanceMark> findByBookingIdIn(Collection<UUID> bookingIds);
}
