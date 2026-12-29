package com.example.studiobooking.common.time;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.function.UnaryOperator;

/**
 * The one place that knows the studio's time rules (ADR-003). Pure: "now" is always passed in.
 *
 * <p>Hours and minutes are elapsed time. Days and months are calendar time at the same local studio time: a time
 * skipped in spring moves forward by the gap, and of a time that happens twice the earlier one counts.
 */
public final class StudioTime {

    private static final Duration CANCEL_BY_BEFORE_START = Duration.ofHours(24);
    private static final Duration PROMOTION_CUTOFF_BEFORE_START = Duration.ofHours(2);
    private static final int IDENTITY_RETENTION_MONTHS = 24;
    private static final int RECENT_CLASS_DAYS = 30;
    private static final int ATTENDANCE_WINDOW_DAYS = 7;
    private static final int UNCONFIRMED_KEPT_DAYS = 7;
    private static final int INACTIVITY_MONTHS = 23;
    private static final int WARNING_DAYS = 30;
    private static final LocalTime DAILY_RUN = LocalTime.of(3, 0);

    private static final DateTimeFormatter LOCAL = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm", Locale.US);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE d MMM uuuu", Locale.US);
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("h:mm a", Locale.US);

    /** A class start typed as studio wall-clock time (FR-95): it must exist exactly once. */
    public sealed interface ClassStart {

        record Valid(Instant instant) implements ClassStart {}

        record Skipped(String message) implements ClassStart {}

        record Repeated(String message) implements ClassStart {}
    }

    private static final DateTimeFormatter SHOWN = DateTimeFormatter.ofPattern("EEE d MMM uuuu, h:mm a z", Locale.US);

    private static final DateTimeFormatter CLOCK_ZONE = DateTimeFormatter.ofPattern("h:mm a z", Locale.US);

    private final ZoneId zone;

    public StudioTime(ZoneId zone) {
        this.zone = zone;
    }

    public ClassStart resolveClassStart(LocalDateTime local) {
        var offsets = zone.getRules().getValidOffsets(local);
        if (offsets.size() == 1) {
            return new ClassStart.Valid(local.toInstant(offsets.getFirst()));
        }
        // No offset: the time is skipped. Two: it happens twice. Both have a transition that says when.
        var changesAt = zone.getRules().getTransition(local).getDateTimeBefore();
        var day = DAY.format(local);
        var at = CLOCK.format(changesAt);
        return offsets.isEmpty()
                ? new ClassStart.Skipped("This time doesn’t exist on " + day + " because clocks go forward at " + at
                        + ". Choose another time.")
                : new ClassStart.Repeated("This time happens twice on " + day + " because clocks go back at " + at
                        + ". Choose another time.");
    }

    /** The calendar date at the studio at this moment. */
    public LocalDate date(Instant instant) {
        return instant.atZone(zone).toLocalDate();
    }

    /** The date as people read it: "Wed 31 Jan 2029". */
    public String displayDate(Instant instant) {
        return DAY.format(instant.atZone(zone));
    }

    /** The studio wall-clock form of an instant, as the contract writes it (StudioLocalDateTime). */
    public String local(Instant instant) {
        return LOCAL.format(instant.atZone(zone));
    }

    /** An instant as people read it, in studio time: "Fri 15 Jan 2027, 10:00 AM EST" (FR-06). */
    public String display(Instant instant) {
        return SHOWN.format(instant.atZone(zone));
    }

    /** A moment later today or on another day, seen from {@code now}: "6:30 PM EST", with the date if not today. */
    public String displayFrom(Instant instant, Instant now) {
        var shown = instant.atZone(zone);
        return shown.toLocalDate().equals(now.atZone(zone).toLocalDate())
                ? CLOCK_ZONE.format(shown)
                : SHOWN.format(shown);
    }

    /** The latest moment a booking can be cancelled online: 24 elapsed hours before the start (RULE-04). */
    public Instant cancelBy(Instant start) {
        return start.minus(CANCEL_BY_BEFORE_START);
    }

    /**
     * The cancel-by time of a booking made by promotion: the usual one, or the promotion cut-off when the promotion
     * comes after it (RULE-09).
     */
    public Instant cancelByForPromotion(Instant start, Instant promotedAt) {
        var usual = cancelBy(start);
        return promotedAt.isAfter(usual) ? promotionCutoff(start) : usual;
    }

    /** When the waitlist closes: 2 elapsed hours before the start (RULE-08). */
    public Instant promotionCutoff(Instant start) {
        return start.minus(PROMOTION_CUTOFF_BEFORE_START);
    }

    /** A class that starts at or before this has reached its cut-off at {@code now} (FR-45). */
    public Instant latestStartPastCutoff(Instant now) {
        return now.plus(PROMOTION_CUTOFF_BEFORE_START);
    }

    /** The last moment attendance can be marked: 7 calendar days after the start, inclusive (RULE-12). */
    public Instant attendanceWindowEnd(Instant start) {
        return calendar(start, time -> time.plusDays(ATTENDANCE_WINDOW_DAYS));
    }

    /** Until when a class keeps who was in it: start plus 24 calendar months (RULE-17). */
    public Instant identityRetainedUntil(Instant start) {
        return calendar(start, time -> time.plusMonths(IDENTITY_RETENTION_MONTHS));
    }

    /** When an unfinished sign-up is deleted: 7 calendar days after the latest one (FR-89). */
    public Instant unconfirmedDeletionDue(Instant signedUpAt) {
        return calendar(signedUpAt, time -> time.plusDays(UNCONFIRMED_KEPT_DAYS));
    }

    /** When an unused account is warned: 23 calendar months after its last activity (FR-87). */
    public Instant inactivityWarningDue(Instant lastActivity) {
        return calendar(lastActivity, time -> time.plusMonths(INACTIVITY_MONTHS));
    }

    /** When a warned account is deleted: 30 calendar days after the warning (FR-88). */
    public Instant inactivityDeletionDue(Instant warnedAt) {
        return calendar(warnedAt, time -> time.plusDays(WARNING_DAYS));
    }

    /** The latest 03:00 studio time at or before {@code now}: the slot of the daily run (ADR-002). */
    public Instant latestDailyRun(Instant now) {
        var today = date(now);
        var slot = today.atTime(DAILY_RUN).atZone(zone).toInstant();
        return slot.isAfter(now)
                ? today.minusDays(1).atTime(DAILY_RUN).atZone(zone).toInstant()
                : slot;
    }

    /** Classes that started at or after this moment are "recent": 30 calendar days back (FR-57). */
    public Instant recentClassesFrom(Instant now) {
        return calendar(now, time -> time.minusDays(RECENT_CLASS_DAYS));
    }

    /**
     * Calendar arithmetic at the same local time. java.time already moves a skipped time forward; for a repeated one
     * it keeps the offset it started with, so ask for the earlier one.
     */
    private Instant calendar(Instant from, UnaryOperator<ZonedDateTime> step) {
        return step.apply(from.atZone(zone)).withEarlierOffsetAtOverlap().toInstant();
    }
}
