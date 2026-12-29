/** Expected texts for a studio wall-clock date, built the way the specification writes them. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const day = (date: string) => new Date(`${date}T00:00:00Z`);
const shift = (date: string, days: number) =>
  new Date(day(date).getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** "Tue 12 Jan 2027" */
export function dayText(date: string): string {
  const d = day(date);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** EST or EDT at midday of that date in New York. */
export function zoneOf(date: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }).formatToParts(
    new Date(`${date}T17:00:00Z`),
  );
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/** The nth Sunday of a month: the clock changes are the 2nd Sunday of March and the 1st of November. */
function nthSunday(year: number, month: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const date = 1 + ((7 - first.getUTCDay()) % 7) + 7 * (n - 1);
  return new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);
}

/** The next clock change after tomorrow: `spring` skips 2:00 to 3:00, `autumn` repeats 1:00 to 2:00. */
export function nextClockChange(season: 'spring' | 'autumn'): string {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const year = new Date().getUTCFullYear();
  return [year, year + 1]
    .map((y) => (season === 'spring' ? nthSunday(y, 3, 2) : nthSunday(y, 11, 1)))
    .find((date) => date > tomorrow) as string;
}

/** The date 24 elapsed hours before `date` at the same clock time, away from the clock changes. */
export const dayBefore = (date: string) => shift(date, -1);

/** A date in the same far range that is not next to a clock change, so "24 hours before" keeps the clock time. */
export function calmDate(date: string): string {
  return zoneOf(shift(date, -2)) === zoneOf(shift(date, 1)) ? date : shift(date, 5);
}

const STEP = 5 * 60_000;
/** Enough to create the class and book it before it starts: a booking after the start is refused. */
const MARGIN = 90_000;

/**
 * The next studio wall-clock start a real class can have (whole 5 minutes) that leaves the margin: the only way a real
 * class gets to its start in a test. America/New_York is a whole number of hours from UTC, so the step is the same.
 */
export function startingSoon(): { date: string; time: string } {
  const start = Math.ceil((Date.now() + MARGIN) / STEP) * STEP;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(start))
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts['year']}-${parts['month']}-${parts['day']}`, time: `${parts['hour']}:${parts['minute']}` };
}
