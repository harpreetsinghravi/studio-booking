package com.example.studiobooking.common.time;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.common.time.StudioTime.ClassStart;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Locale;
import java.util.TimeZone;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** The boundary table of 02-requirements.md, with offsets written out (ADR-003, NFR-06). */
class StudioTimeTest {

    private final StudioTime studio = new StudioTime(ZoneId.of("America/New_York"));

    private static Instant at(String offsetDateTime) {
        return java.time.OffsetDateTime.parse(offsetDateTime).toInstant();
    }

    @ParameterizedTest
    @ValueSource(strings = {"2027-03-14T02:00", "2027-03-14T02:30", "2027-03-14T02:55"})
    @DisplayName("AC-08.7 a time skipped when clocks go forward is refused with the reason")
    void should_refuseASkippedTime(String local) {
        assertThat(studio.resolveClassStart(LocalDateTime.parse(local)))
                .isEqualTo(new ClassStart.Skipped("This time doesn’t exist on Sun 14 Mar 2027 because clocks go"
                        + " forward at 2:00 AM. Choose another time."));
    }

    @ParameterizedTest
    @ValueSource(strings = {"2027-11-07T01:00", "2027-11-07T01:30", "2027-11-07T01:55"})
    @DisplayName("AC-08.8 a time that happens twice when clocks go back is refused with the reason")
    void should_refuseARepeatedTime(String local) {
        assertThat(studio.resolveClassStart(LocalDateTime.parse(local)))
                .isEqualTo(new ClassStart.Repeated("This time happens twice on Sun 7 Nov 2027 because clocks go"
                        + " back at 2:00 AM. Choose another time."));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-03-14T01:55, 2027-03-14T01:55-05:00",
        "2027-03-14T03:00, 2027-03-14T03:00-04:00",
        "2027-11-07T00:55, 2027-11-07T00:55-04:00",
        "2027-11-07T02:00, 2027-11-07T02:00-05:00",
        "2027-01-12T18:30, 2027-01-12T18:30-05:00",
    })
    @DisplayName("AC-08.1 the minutes either side of a clock change are ordinary studio times")
    void should_resolveTimesAroundTheChanges(String local, String expected) {
        assertThat(studio.resolveClassStart(LocalDateTime.parse(local))).isEqualTo(new ClassStart.Valid(at(expected)));
    }

    @ParameterizedTest
    @CsvSource({
        // class start, cancel by (RULE-04: 24 elapsed hours)
        "2027-01-16T10:00-05:00, 2027-01-15T10:00-05:00",
        "2027-03-14T10:00-04:00, 2027-03-13T09:00-05:00",
        "2027-11-07T10:00-05:00, 2027-11-06T11:00-04:00",
        "2027-01-12T18:30-05:00, 2027-01-11T18:30-05:00",
    })
    @DisplayName("AC-10.1 cancel-by is 24 elapsed hours before the start, across both clock changes")
    void should_cancelBy24ElapsedHours(String start, String expected) {
        assertThat(studio.cancelBy(at(start))).isEqualTo(at(expected));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-01-12T18:30-05:00, 2027-01-12T16:30-05:00",
        "2027-03-14T04:00-04:00, 2027-03-14T01:00-05:00",
    })
    @DisplayName("RULE-08 the promotion cut-off is 2 elapsed hours before the start")
    void should_cutOff2ElapsedHoursBefore(String start, String expected) {
        assertThat(studio.promotionCutoff(at(start))).isEqualTo(at(expected));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-01-12T18:30-05:00, 2029-01-12T18:30-05:00",
        // 02:30 is skipped on 11 Mar 2029: forward by the gap.
        "2027-03-11T02:30-05:00, 2029-03-11T03:30-04:00",
        // 01:30 happens twice on 5 Nov 2028: the earlier one, though the start was on winter time.
        "2026-11-05T01:30-05:00, 2028-11-05T01:30-04:00",
        "2028-02-29T10:00-05:00, 2030-02-28T10:00-05:00",
    })
    @DisplayName("RULE-17 identity is kept until start plus 24 calendar months")
    void should_addCalendarMonths(String start, String expected) {
        assertThat(studio.identityRetainedUntil(at(start))).isEqualTo(at(expected));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-02-11T18:30-05:00, 2027-01-12T18:30-05:00",
        // Across the spring change: the same clock reading, one elapsed hour less.
        "2027-04-01T12:00-04:00, 2027-03-02T12:00-05:00",
        "2027-04-13T02:30-04:00, 2027-03-14T03:30-04:00",
        "2027-12-07T01:30-05:00, 2027-11-07T01:30-04:00",
    })
    @DisplayName("FR-57 recent classes start no more than 30 calendar days back")
    void should_goBack30CalendarDays(String now, String expected) {
        assertThat(studio.recentClassesFrom(at(now))).isEqualTo(at(expected));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        // start 12 Jan 18:30 EST: the 24-hour mark is 11 Jan 18:30, the cut-off 12 Jan 16:30.
        "2027-01-10T17:00:00Z, 2027-01-11T23:30:00Z",
        "2027-01-11T23:29:59Z, 2027-01-11T23:30:00Z",
        "2027-01-11T23:30:00Z, 2027-01-11T23:30:00Z",
        "2027-01-11T23:30:01Z, 2027-01-12T21:30:00Z",
        "2027-01-12T21:29:59Z, 2027-01-12T21:30:00Z"
    })
    @DisplayName("RULE-09 a promotion after the 24-hour mark gets the cut-off as its cancel-by time")
    void should_setTheCancelByOfAPromotion(java.time.Instant promotedAt, java.time.Instant expected) {
        var start = java.time.Instant.parse("2027-01-12T23:30:00Z");

        assertThat(studio.cancelByForPromotion(start, promotedAt)).isEqualTo(expected);
    }

    @Test
    @DisplayName("AC-08.1 the machine's zone and language change nothing")
    void should_ignoreTheMachinesZoneAndLocale() {
        var zone = TimeZone.getDefault();
        var locale = Locale.getDefault();
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kolkata"));
            Locale.setDefault(Locale.GERMANY);
            var other = new StudioTime(ZoneId.of("America/New_York"));

            assertThat(other.local(at("2027-01-12T23:30Z"))).isEqualTo("2027-01-12T18:30");
            assertThat(other.resolveClassStart(LocalDateTime.parse("2027-03-14T02:30")))
                    .extracting("message")
                    .asString()
                    .contains("Sun 14 Mar 2027")
                    .contains("2:00 AM");
        } finally {
            TimeZone.setDefault(zone);
            Locale.setDefault(locale);
        }
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        // RULE-12: a plain week, and the week that loses an hour to summer time (167 elapsed hours).
        "2027-01-12T23:30:00Z, 2027-01-19T23:30:00Z",
        "2027-03-09T23:30:00Z, 2027-03-16T22:30:00Z"
    })
    void should_closeAttendanceSevenCalendarDaysLater(java.time.Instant start, java.time.Instant closes) {
        org.assertj.core.api.Assertions.assertThat(
                        new StudioTime(java.time.ZoneId.of("America/New_York")).attendanceWindowEnd(start))
                .isEqualTo(closes);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        // FR-89: 7 calendar days; the week that loses an hour, the week that gains one.
        "2027-01-04T15:00:00Z, 2027-01-11T15:00:00Z",
        "2027-03-10T08:00:00Z, 2027-03-17T07:00:00Z",
        "2027-11-03T07:00:00Z, 2027-11-10T08:00:00Z",
        // 02:30 on Sun 14 Mar does not exist: forward by the gap. 01:30 on Sun 7 Nov twice: the earlier one.
        "2027-03-07T07:30:00Z, 2027-03-14T07:30:00Z",
        "2027-10-31T05:30:00Z, 2027-11-07T05:30:00Z"
    })
    void should_keepAnUnfinishedSignUpSevenCalendarDays(java.time.Instant from, java.time.Instant due) {
        org.assertj.core.api.Assertions.assertThat(
                        new StudioTime(java.time.ZoneId.of("America/New_York")).unconfirmedDeletionDue(from))
                .isEqualTo(due);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        // FR-87: 23 calendar months; a day the target month doesn't have becomes its last one.
        "2027-02-01T15:00:00Z, 2029-01-01T15:00:00Z",
        "2027-03-31T07:00:00Z, 2029-02-28T08:00:00Z",
        "2026-03-31T07:00:00Z, 2028-02-29T08:00:00Z",
        "2027-02-28T15:00:00Z, 2029-01-28T15:00:00Z"
    })
    void should_warnAfter23CalendarMonths(java.time.Instant activity, java.time.Instant due) {
        org.assertj.core.api.Assertions.assertThat(
                        new StudioTime(java.time.ZoneId.of("America/New_York")).inactivityWarningDue(activity))
                .isEqualTo(due);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        // FR-88: 30 calendar days at the same studio time, across the spring change.
        "2029-01-01T08:00:00Z, 2029-01-31T08:00:00Z",
        "2029-03-01T08:00:00Z, 2029-03-31T07:00:00Z"
    })
    void should_deleteThirtyCalendarDaysAfterTheWarning(java.time.Instant warned, java.time.Instant due) {
        org.assertj.core.api.Assertions.assertThat(
                        new StudioTime(java.time.ZoneId.of("America/New_York")).inactivityDeletionDue(warned))
                .isEqualTo(due);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        "2027-01-12T07:59:59Z, 2027-01-11T08:00:00Z",
        "2027-01-12T08:00:00Z, 2027-01-12T08:00:00Z",
        "2027-03-14T06:59:59Z, 2027-03-13T08:00:00Z",
        "2027-03-14T07:00:00Z, 2027-03-14T07:00:00Z",
        "2027-11-07T08:00:00Z, 2027-11-07T08:00:00Z",
        "2027-11-07T07:59:59Z, 2027-11-06T07:00:00Z"
    })
    void should_nameTheSlotOfTheDailyRun(java.time.Instant now, java.time.Instant slot) {
        org.assertj.core.api.Assertions.assertThat(
                        new StudioTime(java.time.ZoneId.of("America/New_York")).latestDailyRun(now))
                .isEqualTo(slot);
    }
}
