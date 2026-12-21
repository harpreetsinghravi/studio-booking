import { StudioDatePipe } from './studio-date-pipe';
import { formatStudioDate } from './studio-date';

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
