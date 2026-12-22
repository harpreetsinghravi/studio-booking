import { StudioDatePipe } from './studio-date-pipe';
import { formatDayAndMonth, formatStudioDate, formatTimeRange, mondayOf, studioInstant } from './studio-date';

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

describe('studio ranges and weeks', () => {
  it('shows one zone for a range, and both when the clocks change in between', () => {
    expect(formatTimeRange('2027-01-12T23:30:00Z', '2027-01-13T01:30:00Z')).toBe('6:30 PM – 8:30 PM EST');
    expect(formatTimeRange('2027-03-14T06:00:00Z', '2027-03-14T08:00:00Z')).toBe('1:00 AM EST – 4:00 AM EDT');
  });

  it('finds the Monday of a week and names it', () => {
    expect(mondayOf('2027-01-17')).toBe('2027-01-11');
    expect(mondayOf('2027-01-18')).toBe('2027-01-18');
    expect(formatDayAndMonth('2027-01-18', '2027-01-04')).toBe('18 January');
    expect(formatDayAndMonth('2027-01-18', '2026-12-22')).toBe('18 January 2027');
  });
});
