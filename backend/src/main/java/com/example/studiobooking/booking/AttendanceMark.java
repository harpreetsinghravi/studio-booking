package com.example.studiobooking.booking;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * Whether the holder of one booking came (data-model.md "attendance_marks"). No row means not marked. The last change
 * is in the audit columns (NFR-14).
 */
@Entity
@Table(name = "attendance_marks")
class AttendanceMark extends BaseEntity {

    @Column(nullable = false, updatable = false)
    private UUID bookingId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AttendanceValue value;

    @Column(nullable = false, updatable = false)
    private Instant firstMarkedAt;

    @Column(nullable = false, updatable = false)
    private UUID firstMarkedBy;

    protected AttendanceMark() {
        // for JPA
        this.bookingId = new UUID(0, 0);
        this.value = AttendanceValue.ATTENDED;
        this.firstMarkedAt = Instant.EPOCH;
        this.firstMarkedBy = new UUID(0, 0);
    }

    static AttendanceMark first(UUID bookingId, AttendanceValue value, Instant at, UUID by) {
        var mark = new AttendanceMark();
        mark.bookingId = bookingId;
        mark.value = value;
        mark.firstMarkedAt = at;
        mark.firstMarkedBy = by;
        return mark;
    }

    void change(AttendanceValue to) {
        value = to;
    }

    UUID getBookingId() {
        return bookingId;
    }

    AttendanceValue getValue() {
        return value;
    }

    Instant getFirstMarkedAt() {
        return firstMarkedAt;
    }
}
