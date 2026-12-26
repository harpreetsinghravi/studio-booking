package com.example.studiobooking.classes;

import com.example.studiobooking.common.time.StudioTime;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * Turns stored classes into the contract's shapes. Hand-written rather than MapStruct: nearly every field that is
 * not copied is a rule (seats left, deadlines, studio-local time) that depends on "now".
 */
@Component
class ClassViews {

    private final StudioTime studioTime;

    ClassViews(StudioTime studioTime) {
        this.studioTime = studioTime;
    }

    ClassSummary summary(ScheduleRow row, String teacherName, Instant now) {
        var seatsLeft = row.capacity() - row.confirmedCount();
        var availability = Availability.of(row.status(), seatsLeft);
        return new ClassSummary(
                row.id(),
                row.title(),
                row.startAt(),
                studioTime.local(row.startAt()),
                end(row.startAt(), row.durationMinutes()),
                row.durationMinutes(),
                teacherName,
                row.capacity(),
                seatsLeft,
                row.status(),
                availability,
                waitlistOpen(availability, row.startAt(), row.waitlistClosedAt(), now),
                money(row.priceUsd()),
                studioTime.promotionCutoff(row.startAt()));
    }

    StaffClassListItem listItem(StaffClassRow row, String teacherName, Instant now) {
        return new StaffClassListItem(
                row.id(),
                row.title(),
                row.startAt(),
                studioTime.local(row.startAt()),
                row.durationMinutes(),
                teacherName,
                row.capacity(),
                row.confirmedCount(),
                row.waitingCount(),
                money(row.priceUsd()),
                row.status(),
                !row.startAt().isAfter(now),
                studioTime.promotionCutoff(row.startAt()));
    }

    StaffClassListItem listItem(StudioClass found, String teacherName, Instant now) {
        return listItem(
                new StaffClassRow(
                        Objects.requireNonNull(found.getId()),
                        found.getTitle(),
                        found.getStartAt(),
                        found.getDurationMinutes(),
                        found.getTeacherId(),
                        found.getCapacity(),
                        found.getConfirmedCount(),
                        found.getWaitingCount(),
                        found.getPriceUsd(),
                        found.getStatus()),
                teacherName,
                now);
    }

    ClassRef reference(StudioClass found, String teacherName) {
        return new ClassRef(
                Objects.requireNonNull(found.getId()),
                found.getTitle(),
                found.getStartAt(),
                end(found.getStartAt(), found.getDurationMinutes()),
                teacherName,
                found.getStatus(),
                studioTime.promotionCutoff(found.getStartAt()));
    }

    ClassDetails details(StudioClass found, String teacherName, Instant now) {
        var start = found.getStartAt();
        var seatsLeft = found.getCapacity() - found.getConfirmedCount();
        var availability = Availability.of(found.getStatus(), seatsLeft);
        var cancelBy = studioTime.cancelBy(start);
        return new ClassDetails(
                Objects.requireNonNull(found.getId()),
                found.getTitle(),
                start,
                studioTime.local(start),
                end(start, found.getDurationMinutes()),
                found.getDurationMinutes(),
                teacherName,
                found.getCapacity(),
                seatsLeft,
                found.getStatus(),
                availability,
                waitlistOpen(availability, start, found.getWaitlistClosedAt(), now),
                money(found.getPriceUsd()),
                studioTime.promotionCutoff(start),
                found.getDescription(),
                !start.isAfter(now),
                cancelBy,
                // Cancelling at exactly the cancel-by time is allowed (RULE-04).
                !now.isAfter(cancelBy));
    }

    StaffClass staff(StudioClass found, UUID id, String teacherName, Instant now) {
        var start = found.getStartAt();
        return new StaffClass(
                id,
                found.getTitle(),
                found.getDescription(),
                start,
                studioTime.local(start),
                end(start, found.getDurationMinutes()),
                found.getDurationMinutes(),
                found.getTeacherId(),
                teacherName,
                found.getCapacity(),
                money(found.getPriceUsd()),
                found.getStatus(),
                found.getConfirmedCount(),
                found.getWaitingCount(),
                found.isHasHistory(),
                found.getConfirmedCount() > 0 || found.getWaitingCount() > 0,
                !start.isAfter(now),
                studioTime.promotionCutoff(start),
                found.getCancelledAt(),
                Objects.requireNonNull(found.getCreatedAt()),
                Objects.requireNonNull(found.getUpdatedAt()),
                Objects.requireNonNull(found.getVersion()));
    }

    private static Instant end(Instant start, int durationMinutes) {
        return start.plus(Duration.ofMinutes(durationMinutes));
    }

    /** FR-03: Full, and the cut-off has neither passed nor been recorded (ADR-001 §6). */
    private boolean waitlistOpen(
            Availability availability, Instant start, @Nullable Instant waitlistClosedAt, Instant now) {
        return availability == Availability.FULL
                && waitlistClosedAt == null
                && now.isBefore(studioTime.promotionCutoff(start));
    }

    private static @Nullable String money(@Nullable BigDecimal amount) {
        return amount == null
                ? null
                : amount.setScale(2, RoundingMode.UNNECESSARY).toPlainString();
    }
}
