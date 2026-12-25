package com.example.studiobooking.booking;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface WaitlistEntryRepository extends JpaRepository<WaitlistEntry, UUID> {

    /** Position = rank among the Waiting entries of the class by join order (ADR-001 §5), so it never has a gap. */
    String PLACED = """
            select new com.example.studiobooking.booking.PlacedEntry(w,
                (select count(o.id) from WaitlistEntry o
                 where o.classId = w.classId and o.queueNo <= w.queueNo
                   and o.status = com.example.studiobooking.booking.WaitlistStatus.WAITING))
            from WaitlistEntry w
            """;

    /** At most one Waiting row per class and customer: uq_waitlist_entries_class_customer_waiting. */
    Optional<WaitlistEntry> findByClassIdAndCustomerIdAndStatus(UUID classId, UUID customerId, WaitlistStatus status);

    /** The longest waiting first, served by ix_waitlist_entries_class_status_queue. */
    List<WaitlistEntry> findByClassIdAndStatusOrderByQueueNo(UUID classId, WaitlistStatus status, Limit limit);

    /** Which class to lock before the caller's own entry is read (see BookingRepository#classIdOf). */
    @Query("select w.classId from WaitlistEntry w where w.id = :id and w.customerId = :customerId")
    Optional<UUID> classIdOfOwn(@Param("id") UUID id, @Param("customerId") UUID customerId);

    @Query(PLACED + "where w.id = :id and w.customerId = :customerId")
    Optional<PlacedEntry> placedOfOwn(@Param("id") UUID id, @Param("customerId") UUID customerId);

    /** Everything one customer still has a record of, served by ix_waitlist_entries_customer_id. */
    @Query(PLACED + "where w.customerId = :customerId")
    List<PlacedEntry> placedByCustomer(@Param("customerId") UUID customerId);

    @Query(PLACED + """
            where w.classId = :classId and w.customerId = :customerId
              and w.status = com.example.studiobooking.booking.WaitlistStatus.WAITING""")
    Optional<PlacedEntry> placedWaiting(@Param("classId") UUID classId, @Param("customerId") UUID customerId);
}
