import type { ClassSummary } from '../../api/types.gen';
import { scheduleWeeks } from './schedule-weeks';

const summary = (id: string, startAt: string, endAt: string): ClassSummary => ({
  id,
  title: `Class ${id}`,
  startAt,
  startLocal: '2027-01-12T18:30',
  endAt,
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 8,
  seatsLeft: 3,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
  promotionCutoff: startAt,
});

const NOW = new Date('2027-01-04T15:00:00Z');

describe('scheduleWeeks', () => {
  it('puts this week and next together, then one group per week, in studio time (AC-09.1)', () => {
    const weeks = scheduleWeeks(
      [
        summary('a', '2027-01-12T23:30:00Z', '2027-01-13T01:30:00Z'),
        summary('b', '2027-01-16T15:00:00Z', '2027-01-16T17:00:00Z'),
        // Monday 00:30 UTC is still Sunday evening in New York: the week before.
        summary('c', '2027-01-18T00:30:00Z', '2027-01-18T02:30:00Z'),
        summary('d', '2027-01-19T23:30:00Z', '2027-01-20T01:30:00Z'),
        summary('e', '2028-01-03T17:00:00Z', '2028-01-03T19:00:00Z'),
      ],
      NOW,
    );
    expect(weeks.map((week) => [week.heading, week.rows.map((row) => row.item.id)])).toEqual([
      ['This week and next', ['a', 'b', 'c']],
      ['Week of 18 January', ['d']],
      ['Week of 3 January 2028', ['e']],
    ]);
    expect(weeks[0].rows[0]).toMatchObject({
      day: '12',
      weekdayMonth: 'Tue Jan',
      spokenDate: 'Tue 12 Jan 2027',
      time: '6:30\u00a0PM – 8:30\u00a0PM\u00a0EST',
      length: '2\u00a0h',
      context: 'Class a, Tue 12 Jan 2027, 6:30 PM EST',
    });
  });

  it('words the price, and has none without one or for a cancelled class (SCR-01)', () => {
    const at = (id: string, extra: Partial<ClassSummary>): ClassSummary => ({
      ...summary(id, '2027-01-12T23:30:00Z', '2027-01-13T01:30:00Z'),
      ...extra,
    });
    const [week] = scheduleWeeks(
      [
        at('a', { priceUsd: '45.00' }),
        at('b', { priceUsd: '45.50' }),
        at('c', { priceUsd: null }),
        at('d', {}),
        at('e', { priceUsd: '45.00', status: 'CANCELLED', availability: 'CANCELLED' }),
        at('f', { priceUsd: '35.00', seatsLeft: 0, availability: 'FULL' }),
      ],
      NOW,
    );
    expect(week.rows.map((row) => row.price)).toEqual(['$45', '$45.50', null, null, null, '$35']);
  });

  it('is empty without classes', () => {
    expect(scheduleWeeks([], NOW)).toEqual([]);
  });
});
