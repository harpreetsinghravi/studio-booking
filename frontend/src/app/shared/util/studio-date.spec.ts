import { StudioDatePipe } from './studio-date-pipe';
import {
  formatDayAndMonth,
  formatStudioDate,
  formatTimeRange,
  keepTogether,
  mondayOf,
  studioInstant,
} from './studio-date';

describe('formatStudioDate', () => {
  it('shows a winter time in EST (UTC-5) with the zone', () => {
    expect(formatStudioDate('2027-01-12T23:30:00Z')).toBe('Tue 12 Jan 2027, 6:30 PM EST');
  });

  it('shows a summer time in EDT (UTC-4) with the zone', () => {
    expect(formatStudioDate('2027-07-13T22:30:00Z')).toBe('Tue 13 Jul 2027, 6:30 PM EDT');
  });

  it('formats just the time of day for the lock-out message (AC-02.3)', () => {
    expect(formatStudioDate('2027-01-12T14:19:00Z', 'time')).toBe('9:19 AM EST');
  });

  it('does not depend on the browser zone across the March clock change', () => {
    expect(formatStudioDate('2027-03-14T06:59:00Z', 'time')).toBe('1:59 AM EST');
    expect(formatStudioDate('2027-03-14T07:00:00Z', 'time')).toBe('3:00 AM EDT');
  });

  it.each([null, undefined, '', 'not a date'])('returns an empty string for %s', (value) => {
    expect(formatStudioDate(value)).toBe('');
  });

  it('is available as a pipe', () => {
    expect(new StudioDatePipe().transform('2027-01-12T14:19:00Z', 'time')).toBe('9:19 AM EST');
  });
});

describe('studioInstant', () => {
  it('reads a wall-clock time as New York time, winter and summer', () => {
    expect(studioInstant('2027-01-12', '18:30')?.toISOString()).toBe('2027-01-12T23:30:00.000Z');
    expect(studioInstant('2027-07-13', '18:30')?.toISOString()).toBe('2027-07-13T22:30:00.000Z');
  });

  it('has no instant for a skipped or repeated time (FR-95), but one either side of it', () => {
    expect(studioInstant('2027-03-14', '02:30')).toBeNull();
    expect(studioInstant('2027-11-07', '01:30')).toBeNull();
    expect(studioInstant('2027-03-14', '03:00')?.toISOString()).toBe('2027-03-14T07:00:00.000Z');
    expect(studioInstant('2027-11-07', '02:00')?.toISOString()).toBe('2027-11-07T07:00:00.000Z');
    expect(studioInstant('', '')).toBeNull();
  });
});

describe('studioInstant with a year below 1000 (R-1)', () => {
  it.each(['0002', '0027', '0202', '9999'])(
    'answers without throwing for the year %s, which typing 2027 passes through',
    (year) => {
      const instant = studioInstant(`${year}-01-12`, '18:30');
      expect(instant === null || Number.isFinite(instant.getTime())).toBe(true);
    },
  );
});

describe('keepTogether', () => {
  it('joins the parts of a time, a day and a length, and leaves the year free to wrap', () => {
    expect(keepTogether('Fri 25 Dec 2026, 6:30 PM EST · 1 h 30 min')).toBe(
      'Fri\u00a025\u00a0Dec 2026, 6:30\u00a0PM\u00a0EST · 1\u00a0h 30\u00a0min',
    );
  });
});

describe('studio ranges and weeks', () => {
  it('shows one zone for a range, and both when the clocks change in between', () => {
    expect(formatTimeRange('2027-01-12T23:30:00Z', '2027-01-13T01:30:00Z')).toBe('6:30 PM – 8:30 PM EST');
    expect(formatTimeRange('2027-03-14T06:00:00Z', '2027-03-14T08:00:00Z')).toBe('1:00 AM EST – 4:00 AM EDT');
  });

  it('names the day of an end that is on another day (E-02)', () => {
    expect(formatTimeRange('2027-03-06T04:00:00Z', '2027-03-06T12:00:00Z')).toBe('11:00 PM – Sat 6 Mar, 7:00 AM EST');
    expect(formatTimeRange('2027-03-06T03:00:00Z', '2027-03-06T05:00:00Z')).toBe('10:00 PM – Sat 6 Mar, 12:00 AM EST');
  });

  it('finds the Monday of a week and names it', () => {
    expect(mondayOf('2027-01-17')).toBe('2027-01-11');
    expect(mondayOf('2027-01-18')).toBe('2027-01-18');
    expect(formatDayAndMonth('2027-01-18', '2027-01-04')).toBe('18 January');
    expect(formatDayAndMonth('2027-01-18', '2026-12-22')).toBe('18 January 2027');
  });
});
