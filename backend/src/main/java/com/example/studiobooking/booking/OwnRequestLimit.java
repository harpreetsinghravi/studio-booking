package com.example.studiobooking.booking;

import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * NFR-12: a customer makes at most 20 bookings of their own in any 60 minutes and 5 of one class in any 24 hours
 * (elapsed time); waitlist joins have the same numbers in a count of their own (ADR-007 point 5). Counted from the
 * stored rows, so nothing extra is kept and a restart forgets nothing.
 */
final class OwnRequestLimit {

    static final int ANY_CLASS = 20;
    static final Duration ANY_CLASS_WINDOW = Duration.ofMinutes(60);

    static final int ONE_CLASS = 5;
    static final Duration ONE_CLASS_WINDOW = Duration.ofHours(24);

    /** Rows made after this moment can still count; an older one never does. */
    static Instant countedSince(Instant now) {
        return now.minus(ONE_CLASS_WINDOW);
    }

    private OwnRequestLimit() {}

    /**
     * The whole seconds until one more request for this class is within both limits, empty if it is now. At exactly
     * 60 minutes or 24 hours a row has left its window.
     *
     * @param made the customer's own requests made after {@link #countedSince}, whatever their order. There is no
     *     upper bound: a parallel request for another class can have read a later time and committed first.
     */
    static Optional<Long> secondsToWait(List<OwnRequest> made, UUID classId, Instant now) {
        var anyClass = wait(made, ANY_CLASS, ANY_CLASS_WINDOW, now);
        var oneClass = wait(
                made.stream().filter(each -> each.classId().equals(classId)).toList(),
                ONE_CLASS,
                ONE_CLASS_WINDOW,
                now);
        var longer = anyClass.compareTo(oneClass) >= 0 ? anyClass : oneClass;
        // Rounded up: whoever waits that long is let through.
        return longer.isZero()
                ? Optional.empty()
                : Optional.of(longer.plusNanos(999_999_999).toSeconds());
    }

    /** How long until fewer than {@code limit} of these are inside the window. */
    private static Duration wait(List<OwnRequest> made, int limit, Duration window, Instant now) {
        var inside = made.stream()
                .map(OwnRequest::at)
                .filter(at -> at.isAfter(now.minus(window)))
                .sorted(Comparator.naturalOrder())
                .toList();
        if (inside.size() < limit) {
            return Duration.ZERO;
        }
        return Duration.between(now, inside.get(inside.size() - limit).plus(window));
    }
}
