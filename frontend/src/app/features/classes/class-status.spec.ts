import type { StaffClassListItem } from '../../api/types.gen';
import { classStatus } from './class-status';

const item = (over: Partial<StaffClassListItem> = {}): StaffClassListItem => ({
  id: 'k1',
  title: 'Pinch pots',
  startAt: '2027-01-16T15:00:00Z',
  startLocal: '2027-01-16T10:00',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  promotionCutoff: '2027-01-16T13:00:00Z',
  capacity: 6,
  confirmedCount: 1,
  waitingCount: 0,
  status: 'SCHEDULED',
  started: true,
  ...over,
});

describe('the status chip of a class (SCR-11, SCR-13)', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['2027-01-16T15:00:00Z', 'Started'],
    ['2027-01-16T16:59:59Z', 'Started'],
    ['2027-01-16T17:00:00Z', 'Ended'],
  ])('at %s a class from 15:00 to 17:00 is "%s"', (now, label) => {
    vi.useFakeTimers({ now: new Date(now) });
    expect(classStatus(item()).label).toBe(label);
  });

  it('is cancelled whatever the time, and scheduled or full before the start', () => {
    expect(classStatus(item({ status: 'CANCELLED' })).label).toBe('Cancelled');
    expect(classStatus(item({ started: false })).label).toBe('Scheduled');
    expect(classStatus(item({ started: false, confirmedCount: 6 })).label).toBe('Full');
  });
});
