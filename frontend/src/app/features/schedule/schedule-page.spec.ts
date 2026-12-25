import { LiveAnnouncer } from '@angular/cdk/a11y';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ClassSummary } from '../../api/types.gen';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { SchedulePage } from './schedule-page';
import { ScheduleStore } from './schedule-store';

const summary = (over: Partial<ClassSummary>): ClassSummary => ({
  id: 'c1',
  title: 'Wheel throwing basics',
  startAt: '2030-01-15T23:30:00Z',
  startLocal: '2030-01-15T18:30',
  endAt: '2030-01-16T01:30:00Z',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 8,
  seatsLeft: 3,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
  priceUsd: '45.00',
  promotionCutoff: '2027-01-12T21:30:00Z',
  ...over,
});

async function render(over: {
  loaded?: boolean;
  failed?: boolean;
  classes?: ClassSummary[];
  hasMore?: boolean;
  outdated?: boolean;
  restored?: boolean;
  refresh?: (beforeChange: () => void) => Promise<void>;
  loadMore?: () => Promise<readonly string[]>;
}) {
  const store = {
    loaded: signal(over.loaded ?? true),
    failed: signal(over.failed ?? false),
    errorReference: signal(undefined),
    classes: signal(over.classes ?? []),
    hasMore: signal(over.hasMore ?? false),
    loadingMore: signal(false),
    moreFailed: signal(false),
    retry: vi.fn(),
    opened: vi.fn(),
    returnTo: null,
    returnTop: null,
    restored: over.restored ? {} : null,
    outdated: signal(over.outdated ?? false),
    checking: signal(false),
    refresh: vi.fn(over.refresh ?? (() => Promise.resolve())),
    loadMore: vi.fn(over.loadMore ?? (() => Promise.resolve([]))),
  };
  const notifier = { info: vi.fn() };
  const announcer = { announce: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: Notifier, useValue: notifier },
      { provide: LiveAnnouncer, useValue: announcer },
      {
        provide: StudioStore,
        useValue: { details: signal({ phone: '(212) 555-0147', email: 'hello@example.com' }) },
      },
    ],
  });
  TestBed.overrideComponent(SchedulePage, { set: { providers: [{ provide: ScheduleStore, useValue: store }] } });
  const fixture = TestBed.createComponent(SchedulePage);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement, store, notifier, announcer };
}

const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

describe('SchedulePage (SCR-01)', () => {
  it('lists classes with seats in words; a cancelled one has no action (AC-09.1)', async () => {
    const { element } = await render({
      classes: [
        summary({}),
        summary({ id: 'c2', title: 'Pinch pots', seatsLeft: 0, availability: 'FULL' }),
        summary({ id: 'c3', title: 'Tiles', status: 'CANCELLED', availability: 'CANCELLED' }),
      ],
    });
    const rows = [...element.querySelectorAll('li.row')];
    expect(rows.map((row) => text(row.querySelector('h3')))).toEqual(['Wheel throwing basics', 'Pinch pots', 'Tiles']);
    expect(text(rows[0])).toContain('3 seats left');
    expect(text(rows[1])).toContain('Full');
    expect(text(rows[2])).toContain('CancelledNot taking place');
    expect(rows[2].querySelector('.action')).toBeNull();
    // The action is named for the class, so that links read apart from each other.
    expect(text(rows[0].querySelector('.action a'))).toBe(
      'Book a seat: Wheel throwing basics, Tue 15 Jan 2030, 6:30 PM EST',
    );
  });

  // US-09, US-18, US-21.
  it('invites booking, and says until when it can be cancelled online', async () => {
    const { element } = await render({ classes: [summary({})] });
    expect(text(element.querySelector('h1'))).toBe('Clay classes in Brook\u00adlyn. Book a seat, pay at the studio.');
    expect(text(element.querySelector('.intro p'))).toBe(
      'Small groups at the wheel, a teacher at your elbow, and a kiln we fire for you. Booking online is free, and you pay the class price at the studio.',
    );
    expect(text(element.querySelector('.small-print'))).toBe(
      'Times are New York time. Classes are for adults, 18 and over. You can cancel online until 24 hours before a class; after that, call the studio on (212) 555-0147.',
    );
  });

  it('leads from a full class to its waitlist, and says until when it is open (AC-09.2)', async () => {
    const { element } = await render({
      classes: [
        summary({ seatsLeft: 0, availability: 'FULL', waitlistOpen: true, promotionCutoff: '2030-01-15T21:30:00Z' }),
      ],
    });
    expect(text(element.querySelector('.action a'))).toContain('Join the waitlist: ');
    expect(text(element.querySelector('.seats'))).toContain('Waitlist open until Tue 15 Jan, 4:30 PM EST');
  });

  it('says that the waitlist of a full class has closed, and offers only a look at it', async () => {
    const { element } = await render({
      classes: [summary({ seatsLeft: 0, availability: 'FULL', waitlistOpen: false })],
    });
    expect(text(element.querySelector('.action a'))).toContain('See class: ');
    expect(text(element.querySelector('.seats'))).toContain('Waitlist closed');
  });

  it('leads from an empty schedule to the booking rules', async () => {
    const { element } = await render({ classes: [] });
    const link = element.querySelector('app-empty-state a[href="/booking-rules"]');
    expect(link?.textContent?.trim()).toBe('Read the booking rules');
  });

  it('shows each price under the seats, and none without one or on a cancelled row (SCR-01)', async () => {
    const { element } = await render({
      classes: [
        summary({}),
        summary({ id: 'c2', priceUsd: '35.50', seatsLeft: 0, availability: 'FULL' }),
        summary({ id: 'c3', priceUsd: null }),
        summary({ id: 'c4', status: 'CANCELLED', availability: 'CANCELLED' }),
      ],
    });
    // SR-01: the price is a paragraph of its own, not text that only CSS sets apart from the seats.
    expect([...element.querySelectorAll('li.row .seats > *:not(app-seat-indicator)')].map((e) => e.tagName)).toEqual(
      expect.arrayContaining(['P']),
    );
    expect(element.querySelector('li.row .seats > span')).toBeNull();
    const seats = [...element.querySelectorAll('li.row .seats')].map((cell) => text(cell) ?? '');
    expect(seats[0]).toContain('$45, paid at the studio');
    expect(seats[1]).toContain('$35.50, paid at the studio');
    expect(seats[2]).not.toContain('paid at the studio');
    expect(seats[3]).not.toContain('paid at the studio');
  });

  it('keeps the year out of the date block and in what a screen reader hears', async () => {
    const { element } = await render({ classes: [summary({})] });
    const date = element.querySelector('li.row .date');
    expect([...(date?.querySelectorAll('[aria-hidden]') ?? [])].map(text)).toEqual(['15', 'Tue Jan']);
    expect(text(date?.querySelector('.visually-hidden') ?? null)).toBe('Tue 15 Jan 2030');
    expect(text(element.querySelector('li.row .meta'))).toBe('6:30 PM – 8:30 PM EST · 2 h · with Mira Chen');
  });

  it('says when nothing is scheduled, with the studio’s contacts (AC-09.5)', async () => {
    const { element } = await render({});
    expect(text(element.querySelector('app-empty-state'))).toContain('No classes scheduled yet. Check back soon.');
    expect(element.querySelector('app-empty-state a[href="tel:2125550147"]')).not.toBeNull();
  });

  it('shows a skeleton while loading', async () => {
    const { element } = await render({ loaded: false });
    expect(element.querySelector('.skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelectorAll('.skeleton .row')).toHaveLength(5);
  });

  it('offers a retry when the schedule cannot be loaded, and keeps focus on the page', async () => {
    const { element, store } = await render({ loaded: false, failed: true });
    expect(text(element.querySelector('app-error-state'))).toContain('Or call the studio on (212) 555-0147.');
    document.body.append(element);
    element.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    expect(store.retry).toHaveBeenCalled();
    expect(document.activeElement?.tagName).toBe('H1');
    element.remove();
  });

  it('says when the list may be out of date, and offers to check again (N-1)', async () => {
    const { element, store } = await render({ classes: [summary({})], outdated: true });
    expect(text(element.querySelector('.outdated p'))).toBe(
      'We couldn’t check for changes, so this list may be out of date.',
    );
    element.querySelector<HTMLButtonElement>('.outdated button')?.click();
    expect(store.refresh).toHaveBeenCalled();
  });

  it('says nothing about a re-read that fails after the page was left (F-2)', async () => {
    let fail: () => void = () => undefined;
    const { fixture, notifier } = await render({
      classes: [summary({})],
      restored: true,
      outdated: true,
      // As the store does: the page is told just before the list changes, then the read settles.
      refresh: (beforeChange) =>
        new Promise<void>((resolve) => {
          fail = () => {
            beforeChange();
            resolve();
          };
        }),
    });
    fixture.destroy();
    fail();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notifier.info).not.toHaveBeenCalled();
  });

  it('announces nothing when more arrives after the page was left (F-2)', async () => {
    let arrive: (ids: string[]) => void = () => undefined;
    const { fixture, element, announcer } = await render({
      classes: [summary({})],
      hasMore: true,
      loadMore: () => new Promise((resolve) => (arrive = resolve)),
    });
    element.querySelector<HTMLButtonElement>('.more-button')?.click();
    fixture.destroy();
    arrive(['c2']);
    // An error from a destroyed injector (NG0911) would fail the run as an unhandled rejection.
    await new Promise((resolve) => setTimeout(resolve));
    expect(announcer.announce).not.toHaveBeenCalled();
  });

  it('asks for more when there is more', async () => {
    const { element, store } = await render({ classes: [summary({})], hasMore: true });
    element.querySelector<HTMLButtonElement>('.more-button')?.click();
    expect(store.loadMore).toHaveBeenCalled();
  });
});
