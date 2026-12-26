package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** The arithmetic of NFR-12's limits on a customer's own bookings and joins. */
class OwnRequestLimitTest {

    private static final Instant NOW = Instant.parse("2027-03-14T12:00:00Z");
    private static final UUID POTS = UUID.fromString("0192f0a0-0000-7000-8000-000000000002");

    private static List<OwnRequest> others(int count, Instant first) {
        return IntStream.range(0, count)
                .mapToObj(i -> new OwnRequest(UUID.randomUUID(), first.plusSeconds(i)))
                .toList();
    }

    private static List<OwnRequest> pots(int count, Instant first) {
        return IntStream.range(0, count)
                .mapToObj(i -> new OwnRequest(POTS, first.plusSeconds(i)))
                .toList();
    }

    @ParameterizedTest
    @CsvSource({"2027-03-14T11:00:01Z, 1", "2027-03-14T11:00:00Z, 0", "2027-03-14T11:30:00Z, 1800"})
    @DisplayName("NFR-12 the 21st in an hour waits until the first of the 20 is exactly 60 minutes old")
    void should_limitTheHour(Instant first, long wait) {
        assertThat(OwnRequestLimit.secondsToWait(others(19, NOW.minusSeconds(60)), POTS, NOW))
                .isEmpty();
        assertThat(OwnRequestLimit.secondsToWait(others(20, first), POTS, NOW).orElse(0L))
                .isEqualTo(wait);
    }

    @ParameterizedTest
    @CsvSource({"2027-03-13T12:00:01Z, 1", "2027-03-13T12:00:00Z, 0", "2027-03-13T13:00:00Z, 3600"})
    @DisplayName("NFR-12 the 6th of one class waits until the first of the 5 is exactly 24 hours old")
    void should_limitTheDayOfAClass(Instant first, long wait) {
        assertThat(OwnRequestLimit.secondsToWait(pots(4, NOW.minusSeconds(60)), POTS, NOW))
                .isEmpty();
        assertThat(OwnRequestLimit.secondsToWait(pots(5, first), POTS, NOW).orElse(0L))
                .isEqualTo(wait);
        assertThat(OwnRequestLimit.secondsToWait(pots(5, first), UUID.randomUUID(), NOW))
                .isEmpty();
    }

    @Test
    @DisplayName("NFR-12 when both limits apply the later moment counts, whichever it is")
    void should_takeTheLater() {
        var classLater = new ArrayList<>(others(20, NOW.minusSeconds(1800)));
        classLater.addAll(pots(5, NOW.minusSeconds(3600 * 2)));
        var hourLater = new ArrayList<>(others(20, NOW.minusSeconds(1800)));
        hourLater.addAll(pots(5, NOW.minusSeconds(86_400 - 60)));

        assertThat(OwnRequestLimit.secondsToWait(classLater, POTS, NOW)).contains(86_400L - 7200);
        assertThat(OwnRequestLimit.secondsToWait(hourLater, POTS, NOW)).contains(1800L);
    }

    @Test
    @DisplayName("ADR-007 a row with a later time counts too, part seconds round up and order doesn't matter")
    void should_countLaterTimesAndRoundUp() {
        var made = new ArrayList<>(others(19, NOW.minusSeconds(10)));
        made.addFirst(new OwnRequest(POTS, NOW.plusMillis(5)));
        assertThat(OwnRequestLimit.secondsToWait(made, POTS, NOW)).contains(3590L);
        assertThat(OwnRequestLimit.secondsToWait(others(20, NOW.minusMillis(3_599_999)), POTS, NOW))
                .contains(1L);
    }

    @Test
    @DisplayName("NFR-12 more than the limit: the wait is until only one below it is left")
    void should_waitForEnoughToLeave() {
        assertThat(OwnRequestLimit.secondsToWait(
                        others(22, NOW.minusSeconds(3000)).reversed(), POTS, NOW))
                .contains(602L);
    }
}
