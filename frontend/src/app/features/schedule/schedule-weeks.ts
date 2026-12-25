import type { ClassSummary } from '../../api/types.gen';
import { formatDuration, formatPrice } from '../../shared/util/class-format';
import {
  formatDayAndMonth,
  formatShortStudioDate,
  formatStudioDate,
  formatTimeRange,
  keepTogether,
  mondayOf,
  studioParts,
} from '../../shared/util/studio-date';

export interface ScheduleRow {
  readonly item: ClassSummary;
  readonly day: string;
  readonly weekdayMonth: string;
  /** For screen readers, where the date numeral's layout would read oddly. */
  readonly spokenDate: string;
  /** "6:30 PM – 8:30 PM EST", with each time unbreakable. */
  readonly time: string;
  /** "2 h", apart so that on handsets it goes with the teacher and no line begins or ends with a dot. */
  readonly length: string;
  /** "$45"; null without a price, and for a cancelled class (SCR-01). */
  readonly price: string | null;
  /** "Sat 16 Jan, 8:00 AM EST" while a full class's waitlist is open, else null. */
  readonly waitlistUntil: string | null;
  /** Full, and nobody can join any more. */
  readonly waitlistClosed: boolean;
  /** Names the class for the row's link: "Wheel throwing basics, Tue 12 Jan 2027, 6:30 PM EST". */
  readonly context: string;
}

export interface ScheduleWeek {
  readonly key: string;
  readonly heading: string;
  readonly rows: readonly ScheduleRow[];
}

/** Groups classes, already in start order, by studio week: the current and next week together (SCR-01). */
export function scheduleWeeks(classes: readonly ClassSummary[], now: Date): ScheduleWeek[] {
  const today = studioParts(now).dayKey;
  const nextMonday = new Date(`${mondayOf(today)}T00:00:00Z`);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
  const soon = nextMonday.toISOString().slice(0, 10);

  const weeks = new Map<string, { heading: string; rows: ScheduleRow[] }>();
  for (const item of classes) {
    const start = studioParts(item.startAt);
    const monday = mondayOf(start.dayKey);
    const key = monday <= soon ? 'soon' : monday;
    const week = weeks.get(key) ?? {
      heading: key === 'soon' ? 'This week and next' : `Week of ${formatDayAndMonth(monday, today)}`,
      rows: [],
    };
    weeks.set(key, week);
    week.rows.push({
      item,
      day: start.day,
      weekdayMonth: `${start.weekday} ${start.month}`,
      spokenDate: `${start.weekday} ${start.day} ${start.month} ${start.year}`,
      time: keepTogether(formatTimeRange(item.startAt, item.endAt)),
      length: keepTogether(formatDuration(item.durationMinutes)),
      price: item.priceUsd && item.availability !== 'CANCELLED' ? formatPrice(item.priceUsd) : null,
      waitlistUntil: item.waitlistOpen ? keepTogether(formatShortStudioDate(item.promotionCutoff)) : null,
      waitlistClosed: item.availability === 'FULL' && !item.waitlistOpen,
      context: `${item.title}, ${formatStudioDate(item.startAt)}`,
    });
  }
  return [...weeks].map(([key, week]) => ({ key, ...week }));
}
