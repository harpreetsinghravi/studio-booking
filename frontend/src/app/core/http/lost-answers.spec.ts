import { TestBed } from '@angular/core/testing';
import { LostAnswers } from './lost-answers';

describe('LostAnswers', () => {
  let lost: LostAnswers;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T10:00:00Z') });
    lost = TestBed.inject(LostAnswers);
  });
  afterEach(() => vi.useRealTimers());

  it('keeps a doubt per person and change for ten minutes (R11)', () => {
    lost.set('u1', 'book c1', true);
    expect([lost.has('u1', 'book c1'), lost.has('u2', 'book c1'), lost.has('u1', 'book c2')]).toEqual([
      true,
      false,
      false,
    ]);
    vi.setSystemTime(new Date('2027-01-04T10:09:59Z'));
    expect(lost.has('u1', 'book c1')).toBe(true);
    vi.setSystemTime(new Date('2027-01-04T10:10:00Z'));
    expect(lost.has('u1', 'book c1')).toBe(false);
  });

  it('forgets for one person when they know, and for all when what all share shows it', () => {
    lost.set('u1', 'role a2 ADMIN', true);
    lost.set('u2', 'role a2 ADMIN', true);
    lost.set('u1', 'role a2 ADMIN', false);
    expect([lost.has('u1', 'role a2 ADMIN'), lost.has('u2', 'role a2 ADMIN')]).toEqual([false, true]);
    lost.shown('role a2 ADMIN');
    expect(lost.has('u2', 'role a2 ADMIN')).toBe(false);
  });
});
