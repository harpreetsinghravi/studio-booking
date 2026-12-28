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
 * One customer's place in one class's queue (data-model.md "waitlist_entries"). Writing one changes the class's
 * counter in the database (R__booking_invariants.sql).
 */
@Entity
@Table(name = "waitlist_entries")
class WaitlistEntry extends BaseEntity {

    @Column(nullable = false, updatable = false)
    private UUID classId;

    /** Null once anonymised. */
    private @Nullable UUID customerId;

    /** The join order, drawn by the database. Only queries read it: the value is not loaded back after an insert. */
    @Column(insertable = false, updatable = false)
    private @Nullable Long queueNo;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private WaitlistStatus status;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false)
    private WaitlistSource source;

    @Column(nullable = false, updatable = false)
    private Instant joinedAt;

    private @Nullable Instant endedAt;

    private @Nullable UUID endedBy;

    protected WaitlistEntry() {
        // for JPA
        this.classId = new UUID(0, 0);
        this.status = WaitlistStatus.WAITING;
        this.source = WaitlistSource.SELF;
        this.joinedAt = Instant.EPOCH;
    }

    /** A place somebody asked for: the customer (FR-40) or staff for them (FR-72). */
    static WaitlistEntry of(WaitlistSource source, UUID classId, UUID customerId, Instant joinedAt) {
        var entry = new WaitlistEntry();
        entry.source = source;
        entry.classId = classId;
        entry.customerId = customerId;
        entry.joinedAt = joinedAt;
        return entry;
    }

    /** Ends a Waiting entry, once: the database refuses any later change (R__booking_invariants.sql). */
    void end(WaitlistStatus as, Instant at, UUID by) {
        if (status != WaitlistStatus.WAITING || as == WaitlistStatus.WAITING) {
            throw new IllegalStateException("Only a Waiting entry can end");
        }
        status = as;
        endedAt = at;
        endedBy = by;
    }

    UUID getClassId() {
        return classId;
    }

    @Nullable
    UUID getCustomerId() {
        return customerId;
    }

    WaitlistStatus getStatus() {
        return status;
    }

    WaitlistSource getSource() {
        return source;
    }

    Instant getJoinedAt() {
        return joinedAt;
    }

    @Nullable
    Instant getEndedAt() {
        return endedAt;
    }
}
