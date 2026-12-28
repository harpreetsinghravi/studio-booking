package com.example.studiobooking.booking;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface BookingRepository extends JpaRepository<Booking, UUID> {

    /** At most one Confirmed row per class and customer: served by uq_bookings_class_customer_confirmed. */
    Optional<Booking> findByClassIdAndCustomerIdAndStatus(UUID classId, UUID customerId, BookingStatus status);

    /**
     * Which class to lock before this booking is read. A plain value on purpose: an entity loaded before the lock
     * would stay in the persistence context as it was then.
     */
    @Query("select b.classId from Booking b where b.id = :id")
    Optional<UUID> classIdOf(@Param("id") UUID id);

    /** The booking row, locked until the transaction ends: one mark at a time, and no cancellation beside it. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from Booking b where b.id = :id")
    Optional<Booking> lockById(@Param("id") UUID id);

    /** The same, only for the caller's own booking (FR-35). */
    @Query("select b.classId from Booking b where b.id = :id and b.customerId = :customerId")
    Optional<UUID> classIdOfOwn(@Param("id") UUID id, @Param("customerId") UUID customerId);

    Optional<Booking> findByIdAndCustomerId(UUID id, UUID customerId);

    /** The booking a promoted entry became, served by uq_bookings_promoted_from_entry_id. */
    @Query("select b.id from Booking b where b.promotedFromEntryId = :entryId")
    Optional<UUID> idOfPromotion(@Param("entryId") UUID entryId);

    /** Everything one customer still has a record of, served by ix_bookings_customer_id. */
    List<Booking> findByCustomerId(UUID customerId);

    /**
     * The customer's own bookings that the limit of NFR-12 counts, cancelled ones included, served by
     * ix_bookings_customer_id. No upper bound on the time (ADR-007 point 5).
     */
    @Query("""
            select new com.example.studiobooking.booking.OwnRequest(b.classId, b.bookedAt) from Booking b
            where b.customerId = :customerId and b.source = com.example.studiobooking.booking.BookingSource.SELF
              and b.bookedAt > :since""")
    List<OwnRequest> ownBookingsAfter(@Param("customerId") UUID customerId, @Param("since") Instant since);

    /** The roster of a class, in booking order, served by ix_bookings_class_id_status. */
    List<Booking> findByClassIdAndStatusOrderByBookedAtAscIdAsc(UUID classId, BookingStatus status);
}
