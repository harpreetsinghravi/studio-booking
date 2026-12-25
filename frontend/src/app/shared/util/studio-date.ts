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

const DAY_MS = 86_400_000;

export interface StudioParts {
  readonly weekday: string;
  readonly day: string;
  readonly month: string;
  readonly year: string;
  /** "6:30 PM" */
  readonly clock: string;
  /** "EST" or "EDT" */
  readonly zone: string;
  /** The calendar day in the studio, "2027-01-12". */
  readonly dayKey: string;
}

const DAY_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: STUDIO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The pieces of an instant in studio time, for layouts that place them apart (the schedule's date numeral). */
export function studioParts(value: string | Date): StudioParts {
  const date = value instanceof Date ? value : new Date(value);
  const part = Object.fromEntries(FORMAT.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    weekday: part['weekday'],
    day: part['day'],
    month: part['month'],
    year: part['year'],
    clock: `${part['hour']}:${part['minute']} ${part['dayPeriod']}`,
    zone: part['timeZoneName'],
    dayKey: DAY_KEY.format(date),
  };
}

/** "Tue 12 Jan 2027" */
export function formatStudioDay(value: string | Date): string {
  const p = studioParts(value);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** "Sat 16 Jan, 8:00 AM EST": a time whose year the page already makes plain (SCR-01). */
export function formatShortStudioDate(value: string | Date): string {
  const p = studioParts(value);
  return `${p.weekday} ${p.day} ${p.month}, ${p.clock} ${p.zone}`;
}

/**
 * "6:30 PM – 8:30 PM EST"; each time keeps its own zone when the clocks change in between. An end on another day names
 * it: "11:00 PM – Sat 6 Mar, 7:00 AM EST".
 */
export function formatTimeRange(start: string | Date, end: string | Date): string {
  const from = studioParts(start);
  const to = studioParts(end);
  const first = from.zone === to.zone ? from.clock : `${from.clock} ${from.zone}`;
  const day = from.dayKey === to.dayKey ? '' : `${to.weekday} ${to.day} ${to.month}, `;
  return `${first} – ${day}${to.clock} ${to.zone}`;
}

const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' });

/** The Monday of the week of a calendar day, both as "2027-01-18". Calendar arithmetic, so no zone is involved. */
export function mondayOf(dayKey: string): string {
  const day = new Date(`${dayKey}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** "18 January", with the year when it isn't `today`'s. */
export function formatDayAndMonth(dayKey: string, today: string): string {
  const day = new Date(`${dayKey}T00:00:00Z`);
  const year = dayKey.slice(0, 4);
  const text = `${day.getUTCDate()} ${MONTH_DAY.format(day)}`;
  return year === today.slice(0, 4) ? text : `${text} ${year}`;
}

const WALL = new Intl.DateTimeFormat('en-CA', {
  timeZone: STUDIO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function wallTime(instant: number): string {
  const p = Object.fromEntries(WALL.formatToParts(instant).map((part) => [part.type, part.value]));
  // "27" for the year 27: without the padding the text is no date, and the instant of it is NaN.
  return `${p['year'].padStart(4, '0')}-${p['month']}-${p['day']}T${p['hour']}:${p['minute']}`;
}

/**
 * The instant of a studio wall-clock time ("2027-01-12", "18:30"), or null when it doesn't exist or happens twice
 * that day (the clock change). Only for previews: the server resolves and refuses times itself (FR-95).
 */
export function studioInstant(date: string, time: string): Date | null {
  const wall = `${date}T${time}`;
  const asUtc = Date.parse(`${wall}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  // The offsets in force a day either side cover both sides of a clock change.
  const offsets = [-DAY_MS, DAY_MS]
    .map((shift) => Date.parse(`${wallTime(asUtc + shift)}:00Z`) - (asUtc + shift))
    // A preview must never throw: a year the formatter can't write back has no offset.
    .filter((offset) => Number.isFinite(offset));
  const matches = [...new Set(offsets.map((offset) => asUtc - offset))].filter((instant) => wallTime(instant) === wall);
  return matches.length === 1 ? new Date(matches[0]) : null;
}

/**
 * The same text with non-breaking spaces inside each time ("6:30 PM EST"), day ("Fri 25 Dec") and length ("2 h"), so
 * that a narrow line never splits one. The year may still wrap: a whole date is too wide for 320px at 200% text.
 */
export function keepTogether(text: string): string {
  return text
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}) ([A-Z][a-z]{2})\b/g, '$1\u00a0$2\u00a0$3')
    .replace(/(\d:\d\d) ([AP]M)\b/g, '$1\u00a0$2')
    .replace(/\b([AP]M) (E[SD]T)\b/g, '$1\u00a0$2')
    .replace(/(\d) (h|min)\b/g, '$1\u00a0$2');
}
