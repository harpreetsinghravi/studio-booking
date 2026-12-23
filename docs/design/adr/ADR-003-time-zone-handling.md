# ADR-003: Instants in storage and API, studio-time rules in one server component

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-05, FR-06, FR-36, FR-55, FR-57, FR-69, FR-70, FR-86..FR-89, FR-95; RULE-04, RULE-08, RULE-09, RULE-12, RULE-17; NFR-06; time rules 1–4

## Context
- One studio in America/New_York. Every displayed time is studio time with its EST/EDT abbreviation, whatever the viewer's zone (FR-06).
- Hours are elapsed time (24 h cancel-by, 2 h cut-off, durations, link lifetimes). Days and months are calendar time at the same local time: 7-day attendance window, 7-day unconfirmed deletion, 30-day warning, 23/24 months. In a spring-forward gap the time moves forward by the gap; in a fall-back overlap the earlier occurrence counts (time rule 3).
- A class start must exist exactly once in studio time (FR-95). The browser clock never decides a deadline (NFR-06).
- PostgreSQL's `now()` is the transaction **start** time, so a transaction that waited for a lock would judge a deadline on a stale time (time rule 1).

## Decision
1. **Store instants.** Every time column is `timestamptz`. Hibernate binds in UTC (`hibernate.jdbc.time_zone: UTC`, already in the template). Java uses `Instant`.
2. **One component owns the studio rules:** `common.time.StudioTime`, a pure class. The zone comes from `app.studio.time-zone` (default and only supported value `America/New_York`).
   - `cancelBy(start) = start − 24 h` and `promotionCutoff(start) = start − 2 h` (Instant arithmetic, elapsed).
   - `cancelByForPromotion(start, promotedAt)` = the cut-off if `promotedAt > start − 24 h`, otherwise `start − 24 h` (RULE-09).
   - `attendanceWindowEnd(start)`, `identityRetainedUntil(start)`, `inactivityWarningDue(lastActivity)`, `deletionDue(warnedAt)`, `unconfirmedExpiry(adultConfirmedAt)` (the latest sign-up, CR-2), `recentClassesFrom(now)` all use `ZonedDateTime.ofInstant(i, zone).plusDays(n)` or `.plusMonths(n)` (or `minusDays`), then `.withEarlierOffsetAtOverlap().toInstant()`. `java.time` already moves a gap time forward by the gap's length. `withEarlierOffsetAtOverlap()` is needed because `plusX` keeps the original offset in an overlap when it is valid, and for an EST start that would pick the *later* occurrence.
   - `resolveClassStart(LocalDateTime)` uses `zone.getRules().getValidOffsets(ldt)`: 0 offsets → field error `nonexistent-local-time`, 2 → `ambiguous-local-time`, each with the exact message from the field rules ("This time doesn’t exist on Sun 14 Mar 2027 because clocks go forward at 2:00 AM. Choose another time." and the 7 Nov equivalent).
3. **"Now" is `Instant.now(clock)` from the injected `Clock` bean, read after the class lock is granted** (ADR-001), once per command, and passed down. Database defaults (`now()`) fill audit columns only, never business times.
4. **API format.** Responses carry instants as RFC 3339 `date-time` in UTC (`2027-01-12T23:30:00Z`), per api-standards. Staff send a class start as a studio-local `startLocal` (`2027-01-12T18:30`, no offset) and the server resolves it (2). The schedule and class responses also return `startLocal` and the derived deadlines (`cancelBy`, `promotionCutoff`), so the SPA never computes a rule.
5. **Display.** The SPA formats with `Intl.DateTimeFormat('en-US', { timeZone: studio.timeZone, timeZoneName: 'short', … })`, wrapped in one `StudioDatePipe`. The zone comes from `GET /studio`. Output such as "Tue 12 Jan 2027, 6:30 PM EST" is unit-tested across both 2027 DST changes. No browser-local formatting anywhere (enforced in code review and a lint rule banning `Date.prototype.toLocale*String` without `timeZone`).
6. **Stored derived instants.** `bookings.cancel_by` is computed when the booking is created and never recomputed (FR-36). `classes.identity_retained_until` is computed at create and at a start change. Both are tested at −1 s, 0 s and +1 s.
7. **Time-zone data:** `java.time` uses the JDK's bundled tzdb, not the OS. Temurin 25 updates carry tzdata updates; the pack's EOL check already tracks Temurin. ⚠️ A future change to US DST law would need a JDK update before it takes effect.

## Consequences
- Positive: all rules sit in one unit-testable class. `StudioTimeTest` holds the boundary table from `02-requirements.md` (RULE-04, RULE-08, RULE-09, RULE-12, RULE-17 examples, including 14 Mar and 7 Nov 2027).
- Positive: the API is unambiguous (UTC instants), and every display is the same for every viewer.
- Negative: the frontend depends on `Intl` zone data in the browser. All target browsers (NFR-19) ship it ⚠️ (general knowledge; covered by the Playwright browser projects).
- Neutral: SQL never does studio-time arithmetic. Queries compare against instants computed in Java, for example the daily run's cutoff values.

## Alternatives considered
- **Storing local date-time plus zone:** every comparison would have to convert, and indexes on the instant would be lost. Rejected.
- **SQL arithmetic (`AT TIME ZONE … + interval '24 months'`):** PostgreSQL's handling of gaps and overlaps differs from time rule 3, and the logic would live in two places. Rejected.
- **Letting the SPA send offsets for class starts:** the browser's zone and DST data would decide FR-95. Rejected.
