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
      year: '2027',
      spokenDate: 'Tue 12 Jan 2027',
      meta: '6:30 PM – 8:30 PM EST · 2 h · with Mira Chen',
      context: 'Class a, Tue 12 Jan 2027, 6:30 PM EST',
    });
  });

  it('is empty without classes', () => {
    expect(scheduleWeeks([], NOW)).toEqual([]);
  });
});
