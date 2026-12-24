package com.example.studiobooking.booking;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface BookingRepository extends JpaRepository<Booking, UUID> {

    /** At most one Confirmed row per class and customer: served by uq_bookings_class_customer_confirmed. */
    Optional<Booking> findByClassIdAndCustomerIdAndStatus(UUID classId, UUID customerId, BookingStatus status);
}
