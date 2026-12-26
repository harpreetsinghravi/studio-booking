package com.example.studiobooking.classes;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

/**
 * One session of a class (data-model.md "classes"). The seat counters and {@code has_history} are never written from
 * here: triggers own them (ADR-001).
 */
@Entity
@Table(name = "classes")
class StudioClass extends BaseEntity {

    @Column(nullable = false)
    private String title;

    @Column(nullable = false)
    private String description;

    @Column(nullable = false)
    private Instant startAt;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(nullable = false)
    private int durationMinutes;

    @Column(nullable = false)
    private UUID teacherId;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(nullable = false)
    private int capacity;

    @Column(precision = 5, scale = 2)
    private @Nullable BigDecimal priceUsd;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ClassStatus status;

    @Column(insertable = false)
    private @Nullable Instant cancelledAt;

    // Written here, read by the audit of a cancelled class.
    @SuppressWarnings("unused")
    @Column(insertable = false)
    private @Nullable UUID cancelledBy;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(nullable = false, insertable = false, updatable = false)
    private int confirmedCount;

    @Column(nullable = false, insertable = false, updatable = false)
    private int waitingCount;

    @Column(nullable = false, insertable = false, updatable = false)
    private boolean hasHistory;

    /** Recorded by the cut-off job ({@link ClassWaitlists}); cleared or set here by staff commands. */
    @Column(insertable = false)
    private @Nullable Instant waitlistClosedAt;

    // Written here, read by the daily run (FR-86).
    @SuppressWarnings("unused")
    @Column(nullable = false)
    private Instant identityRetainedUntil;

    protected StudioClass() {
        // for JPA
        this.title = "";
        this.description = "";
        this.startAt = Instant.EPOCH;
        this.teacherId = new UUID(0, 0);
        this.status = ClassStatus.SCHEDULED;
        this.identityRetainedUntil = Instant.EPOCH;
    }

    private StudioClass(Details details, Instant startAt, Instant identityRetainedUntil) {
        this.title = details.title();
        this.description = details.description();
        this.durationMinutes = details.durationMinutes();
        this.teacherId = details.teacherId();
        this.capacity = details.capacity();
        this.priceUsd = details.priceUsd();
        this.status = ClassStatus.SCHEDULED;
        this.startAt = startAt;
        this.identityRetainedUntil = identityRetainedUntil;
    }

    /** What staff choose about a class, apart from when it starts. */
    record Details(
            String title,
            String description,
            int durationMinutes,
            UUID teacherId,
            int capacity,
            @Nullable BigDecimal priceUsd) {}

    static StudioClass scheduled(Details details, Instant startAt, Instant identityRetainedUntil) {
        return new StudioClass(details, startAt, identityRetainedUntil);
    }

    /**
     * An edit of a class that has not started (FR-58, FR-59). The caller holds the class lock and has checked the
     * rules; an edit that changes nothing leaves the version as it is.
     */
    void edit(Details details, Instant startAt, Instant identityRetainedUntil) {
        this.title = details.title();
        this.description = details.description();
        this.durationMinutes = details.durationMinutes();
        this.teacherId = details.teacherId();
        this.capacity = details.capacity();
        this.priceUsd = details.priceUsd();
        if (!startAt.equals(this.startAt)) {
            // A moved class has a new cut-off. Only a class with nobody booked or waiting can be moved, and a
            // waitlist recorded as closed at the old time would stay closed for good.
            this.waitlistClosedAt = null;
        }
        this.startAt = startAt;
        this.identityRetainedUntil = identityRetainedUntil;
    }

    /**
     * FR-63. The caller holds the class lock and has ended every booking and entry: the database refuses the class
     * otherwise (ck_classes_cancelled_empty). The waitlist is closed with it, so the cut-off job passes it by.
     */
    void cancel(Instant at, UUID by) {
        this.status = ClassStatus.CANCELLED;
        this.cancelledAt = at;
        this.cancelledBy = by;
        if (this.waitlistClosedAt == null) {
            this.waitlistClosedAt = at;
        }
    }

    String getTitle() {
        return title;
    }

    String getDescription() {
        return description;
    }

    Instant getStartAt() {
        return startAt;
    }

    int getDurationMinutes() {
        return durationMinutes;
    }

    UUID getTeacherId() {
        return teacherId;
    }

    int getCapacity() {
        return capacity;
    }

    @Nullable
    BigDecimal getPriceUsd() {
        return priceUsd;
    }

    ClassStatus getStatus() {
        return status;
    }

    @Nullable
    Instant getCancelledAt() {
        return cancelledAt;
    }

    int getConfirmedCount() {
        return confirmedCount;
    }

    int getWaitingCount() {
        return waitingCount;
    }

    boolean isHasHistory() {
        return hasHistory;
    }

    @Nullable
    Instant getWaitlistClosedAt() {
        return waitlistClosedAt;
    }
}
