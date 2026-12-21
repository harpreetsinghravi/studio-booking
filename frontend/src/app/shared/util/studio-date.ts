/** All studio times are shown in the studio's zone with the zone abbreviation (FR-06, ADR-003). */
export const STUDIO_TIME_ZONE = 'America/New_York';

const FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: STUDIO_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

export type StudioDateFormat = 'full' | 'time';

/**
 * Formats an instant as studio time. `full` reads "Tue 12 Jan 2027, 6:30 PM EST", `time` reads "9:19 AM EST".
 * Returns an empty string for a missing or invalid value, so templates never show "Invalid Date".
 */
export function formatStudioDate(value: string | Date | null | undefined, format: StudioDateFormat = 'full'): string {
  if (value === null || value === undefined) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const part = Object.fromEntries(FORMAT.formatToParts(date).map((p) => [p.type, p.value]));
  const time = `${part['hour']}:${part['minute']} ${part['dayPeriod']} ${part['timeZoneName']}`;
  return format === 'time' ? time : `${part['weekday']} ${part['day']} ${part['month']} ${part['year']}, ${time}`;
}
