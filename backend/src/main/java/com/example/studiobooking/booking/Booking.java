package com.example.studiobooking.booking;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One seat of one class (data-model.md "bookings"). Inserting one raises the class's counter in the database
 * (R__booking_invariants.sql); the class is never written from here.
 */
@Entity
@Table(name = "bookings")
class Booking extends BaseEntity {

    @Column(nullable = false, updatable = false)
    private UUID classId;

    /** Null once anonymised. */
    private @Nullable UUID customerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private BookingStatus status;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false)
    private BookingSource source;

    @Column(nullable = false, updatable = false)
    private Instant bookedAt;

    /** Fixed when the booking is made, never recomputed (FR-36). */
    @Column(nullable = false, updatable = false)
    private Instant cancelBy;

    private @Nullable Instant cancelledAt;

    private @Nullable UUID cancelledBy;

    protected Booking() {
        // for JPA
        this.classId = new UUID(0, 0);
        this.status = BookingStatus.CONFIRMED;
        this.source = BookingSource.SELF;
        this.bookedAt = Instant.EPOCH;
        this.cancelBy = Instant.EPOCH;
    }

    private Booking(UUID classId, UUID customerId, BookingSource source, Instant bookedAt, Instant cancelBy) {
        this();
        this.classId = classId;
        this.customerId = customerId;
        this.source = source;
        this.bookedAt = bookedAt;
        this.cancelBy = cancelBy;
    }

    /** A customer's own booking (FR-26). */
    static Booking bySelf(UUID classId, UUID customerId, Instant bookedAt, Instant cancelBy) {
        return new Booking(classId, customerId, BookingSource.SELF, bookedAt, cancelBy);
    }

    /** Ends a Confirmed booking, once: the database refuses any later change (R__booking_invariants.sql). */
    void cancel(BookingStatus as, Instant at, UUID by) {
        if (status != BookingStatus.CONFIRMED || as == BookingStatus.CONFIRMED) {
            throw new IllegalStateException("Only a Confirmed booking can be cancelled");
        }
        status = as;
        cancelledAt = at;
        cancelledBy = by;
    }

    UUID getClassId() {
        return classId;
    }

    @Nullable
    UUID getCustomerId() {
        return customerId;
    }

    BookingStatus getStatus() {
        return status;
    }

    BookingSource getSource() {
        return source;
    }

    Instant getBookedAt() {
        return bookedAt;
    }

    Instant getCancelBy() {
        return cancelBy;
    }

    @Nullable
    Instant getCancelledAt() {
        return cancelledAt;
    }
}
