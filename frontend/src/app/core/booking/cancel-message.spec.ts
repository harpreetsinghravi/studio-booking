import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MyBooking } from '../../api/types.gen';
import type { CancelOutcome, CancelState } from './cancel-booking-store';
import { CancelMessage, cancelHeading } from './cancel-message';

const booking = {
  id: 'b1',
  classInfo: {
    id: 'c1',
    title: 'Pinch pots',
    startAt: '2027-01-16T15:00:00Z',
    endAt: '2027-01-16T17:00:00Z',
    teacherName: 'Mira Chen',
    promotionCutoff: '2027-01-16T13:00:00Z',
    status: 'SCHEDULED',
  },
  cancellableOnline: true,
} as MyBooking;

// R1: after an unanswered request, no wording says that the booking was not cancelled.
describe('CancelMessage after a lost answer', () => {
  it.each<CancelOutcome>([
    { kind: 'changed', unsure: true },
    { kind: 'too-late', studioPhone: null, unsure: true },
    { kind: 'started', unsure: true },
  ])('is not sure: $kind', async (outcome) => {
    const state: CancelState = { ...outcome, booking };
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CancelMessage);
    fixture.componentRef.setInput('state', state);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('not sure whether your booking');
    expect(text).not.toMatch(/was not cancelled|has not been cancelled|Nothing was cancelled/);
    if (outcome.kind !== 'changed') expect(cancelHeading(state).heading).toBe('We’re not sure yet');
  });
});
