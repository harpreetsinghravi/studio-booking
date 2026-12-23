import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import type { ClassDetails } from '../../api/types.gen';
import { StudioStore } from '../../core/studio/studio-store';
import { ClassDetailsPage } from './class-details-page';
import { ClassDetailsStore } from './class-details-store';

const details = (over: Partial<ClassDetails> = {}): ClassDetails => ({
  id: 'c1',
  title: 'Wheel throwing basics',
  description: 'Centre a ball of clay.\n\nTwo bowls.',
  startAt: '2027-01-12T23:30:00Z',
  startLocal: '2027-01-12T18:30',
  endAt: '2027-01-13T01:30:00Z',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 8,
  seatsLeft: 3,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
  priceUsd: '45.00',
  started: false,
  promotionCutoff: '2027-01-12T21:30:00Z',
  cancelByIfBookedNow: '2027-01-11T23:30:00Z',
  cancellableOnlineIfBookedNow: true,
  ...over,
});

async function render(value: ClassDetails | undefined, errorStatus?: number) {
  const resource = {
    hasValue: () => value !== undefined,
    value: () => value,
    error: () => (errorStatus ? new Error('failed') : undefined),
    statusCode: () => errorStatus,
    isLoading: () => value === undefined && !errorStatus,
    reload: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: StudioStore,
        useValue: { name: signal('Fig Street Pottery'), details: signal({ phone: '(212) 555-0147' }) },
      },
    ],
  });
  TestBed.overrideComponent(ClassDetailsPage, {
    set: { providers: [{ provide: ClassDetailsStore, useValue: { read: () => resource } }] },
  });
  const fixture = TestBed.createComponent(ClassDetailsPage);
  fixture.componentRef.setInput('id', 'c1');
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  return { element, resource, text: () => element.textContent?.replace(/\s+/g, ' ') ?? '' };
}

describe('ClassDetailsPage (SCR-02)', () => {
  it('shows the facts, the price and the cancel-by time in studio time (AC-10.1)', async () => {
    const { element, text } = await render(details());
    expect(element.querySelector('h1')?.textContent).toBe('Wheel throwing basics');
    expect(text()).toContain('Tue 12 Jan 20276:30 PM – 8:30 PM EST');
    expect(text()).toContain('3 seats left of 8');
    expect(text()).toContain('$45, paid at the studio');
    expect(text()).toContain('If you book now, you can cancel online until Mon 11 Jan 2027, 6:30 PM EST.');
    expect(text()).toContain('Mira Chen');
    expect(element.querySelectorAll('.paragraph')).toHaveLength(2);
    expect(element.querySelector('.jump')?.textContent).toBe('Seats and price: 3 left, $45');
    expect(TestBed.inject(Title).getTitle()).toBe('Wheel throwing basics, Tue 12 Jan | Fig Street Pottery');
  });

  const NOT_OPEN = 'Online booking isn’t open yet.';

  // D-1: said above the cancellation rule, which stays as AC-10.1 words it.
  it.each([
    ['a free-to-cancel card', {}, `${NOT_OPEN} The cancellation rule below applies once it opens.`],
    [
      'a too-late-to-cancel card',
      { cancellableOnlineIfBookedNow: false },
      `${NOT_OPEN} The cancellation rule below applies once it opens.`,
    ],
    ['a full card', { seatsLeft: 0, availability: 'FULL' as const }, NOT_OPEN],
    ['a started class', { started: true }, NOT_OPEN],
  ])('says online booking isn’t open yet on %s', async (_name, over, expected) => {
    const { element } = await render(details(over));
    const note = element.querySelector('aside .not-open');
    expect(note?.textContent?.replace(/\s+/g, ' ').trim()).toBe(expected);
  });

  it('promises only what holds for every class (D1a-2)', async () => {
    const { element } = await render(details());
    const list = element.querySelector('article ul')?.textContent ?? '';
    expect(list).toContain('We provide aprons.');
    expect(list).not.toMatch(/experience|nails/i);
  });

  it.each([
    [{ started: true }, 'This class has already started.', ['When', 'Price']],
    [{ status: 'CANCELLED', availability: 'CANCELLED' }, 'This class has been cancelled.', ['When']],
  ] as const)('says under the title that there is nothing to book: %o (D1a-3)', async (over, message, facts) => {
    const { element } = await render(details(over));
    const top = element.querySelector('article h1 + .status-top');
    expect(top?.textContent).toContain(message);
    expect(top?.querySelector('a[href="/"]')?.textContent).toBe('See other classes');
    expect(element.querySelector('.jump')).toBeNull();
    expect([...element.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(facts);
  });

  it('gives a full class a way on', async () => {
    const { element } = await render(details({ seatsLeft: 0, availability: 'FULL' }));
    const card = element.querySelector('aside');
    expect(card?.textContent).toContain('This class is full.');
    expect(card?.querySelector('a[href="/"]')?.textContent).toBe('See other classes');
  });

  it('gives the note’s heading and text to a screen reader as two paragraphs (SR-01)', async () => {
    const { element } = await render(details({ priceUsd: null }));
    const parts = [...element.querySelectorAll('.note > p')].map((p) => p.textContent?.trim());
    expect(parts).toHaveLength(2);
    expect(parts[0]).toBe('Free to cancel');
  });

  it('shows no price when none is set (AC-10.2)', async () => {
    const { element, text } = await render(details({ priceUsd: null }));
    expect(text()).not.toContain('$');
    expect([...element.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['When', 'Seats']);
  });

  it('warns when a booking made now could not be cancelled online (FR-32)', async () => {
    const { text } = await render(details({ cancellableOnlineIfBookedNow: false }));
    expect(text()).toContain('this booking can’t be cancelled online');
    expect(text()).not.toContain('If you book now');
  });

  it.each([
    [{ status: 'CANCELLED', availability: 'CANCELLED' }, 'This class has been cancelled.'],
    [{ started: true }, 'This class has already started.'],
    [{ seatsLeft: 0, availability: 'FULL' }, 'Full'],
  ] as const)('promises no booking for %o', async (over, message) => {
    const { text } = await render(details(over));
    expect(text()).toContain(message);
    expect(text()).not.toContain('If you book now');
  });

  it('says "Class not found" with a way to the schedule (AC-10.3)', async () => {
    const { element } = await render(undefined, 404);
    expect(element.querySelector('h1')?.textContent).toBe('Class not found');
    expect(element.querySelector('a[href="/"]')?.textContent).toBe('See the schedule');
    expect(TestBed.inject(Title).getTitle()).toBe('Class not found | Fig Street Pottery');
  });

  it('says "Class not found" for an address that cannot be an id (E-10)', async () => {
    const { element } = await render(undefined, 400);
    expect(element.querySelector('h1')?.textContent).toBe('Class not found');
  });

  it('shows the end date of a class that runs past midnight (E-02)', async () => {
    const { text } = await render(details({ startAt: '2027-01-13T04:00:00Z', endAt: '2027-01-13T12:00:00Z' }));
    expect(text()).toContain('11:00 PM – Wed 13 Jan, 7:00 AM EST');
  });

  it('offers a retry for any other failure', async () => {
    const { element, resource } = await render(undefined, 503);
    element.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    expect(resource.reload).toHaveBeenCalled();
  });
});
