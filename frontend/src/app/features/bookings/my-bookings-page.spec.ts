import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyBooking, MyBookingItem, MyWaitlistEntry, PageMyBookingItem } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { StudioStore } from '../../core/studio/studio-store';
import { MyBookingsPage } from './my-bookings-page';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const booking = (id: string, title: string, startAt: string, over: Partial<MyBooking> = {}): MyBooking => ({
  id,
  classInfo: {
    id: `class-${id}`,
    title,
    startAt,
    endAt: new Date(Date.parse(startAt) + 7_200_000).toISOString(),
    teacherName: 'Mira Chen',
    promotionCutoff: new Date(Date.parse(startAt) - 7_200_000).toISOString(),
    status: 'SCHEDULED',
  },
  status: 'CONFIRMED',
  source: 'SELF',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: new Date(Date.parse(startAt) - 86_400_000).toISOString(),
  cancellableOnline: true,
  ...over,
});
const item = (mine: MyBooking): MyBookingItem => ({
  kind: 'BOOKING',
  id: mine.id,
  classInfo: mine.classInfo,
  sortAt: mine.classInfo.startAt,
  booking: mine,
});
const pageOf = (bookings: MyBooking[], number = 0, totalPages = bookings.length ? 1 : 0): PageMyBookingItem => ({
  content: bookings.map(item),
  page: { number, size: 20, totalElements: bookings.length, totalPages },
});

// US-21's and US-20's DST example (AC-20.5): the class is in EDT, the cancel-by time in EST.
const dst = booking('b1', 'Glazing workshop', '2027-03-14T14:00:00Z');
const late = booking('b2', 'Pinch pots', '2027-01-05T15:00:00Z', { cancellableOnline: false });

describe('MyBookingsPage (SCR-08; US-20, US-21)', () => {
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<MyBookingsPage>>;
  let element: HTMLElement;

  async function settle() {
    for (let round = 0; round < 4; round++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }
  async function take(match: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= backend.match((request) => request.urlWithParams.includes(match))[0];
      expect(found, match).toBeDefined();
    });
    return found as TestRequest;
  }
  const answer = async (match: string, body: object, status = 200) => {
    (await take(match)).flush(body, { status, statusText: 'x' });
    await settle();
  };
  /** Both lists, and the question who is signed in before they are shown. */
  const lists = async (upcoming: PageMyBookingItem, past: PageMyBookingItem) => {
    await answer('scope=UPCOMING', upcoming);
    await answer('scope=PAST', past);
    await answer('/auth/me', ana);
  };

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: StudioStore,
          useValue: { name: () => 'Fig Street Pottery', details: () => ({ phone: '(212) 555-0147' }) },
        },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const signedIn = TestBed.inject(AuthStore).refresh();
    await answer('/auth/me', ana);
    await signedIn;
    fixture = TestBed.createComponent(MyBookingsPage);
    element = fixture.nativeElement;
    document.body.append(element);
  }

  // "Today" decides what is finished and what can still be booked; only the date is faked.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-04T15:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  const text = (selector = '.page') => element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const buttons = () => [...element.querySelectorAll<HTMLButtonElement>('.cancel-button')];
  const rows = (heading: string) =>
    [...element.querySelectorAll(`ol[aria-labelledby="${heading}"] h3`)].map((h3) => h3.textContent?.trim());
  const dialog = () => document.querySelector('mat-dialog-container');
  const choose = async (label: string) => {
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)?.click();
    await settle();
    await vi.waitFor(() => expect(dialog()).toBeNull());
  };

  async function answerSignOut(path: string, status = 204) {
    (await take(path)).flush(null, { status, statusText: 'x' });
    await settle();
  }

  it('does not send somebody who signs out here to "You’ve been signed out", however slow the token is', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    const out = TestBed.inject(AuthStore).signOut();
    await answerSignOut('/auth/logout');
    // The session is over and the next token still on its way: the page has seen that nobody is signed in.
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
    await answerSignOut('/auth/csrf');
    await out;
  });

  it('says the session ended where it does so after a sign-out that was refused', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    const out = TestBed.inject(AuthStore)
      .signOut()
      .catch(() => 'refused');
    await answerSignOut('/auth/logout', 429);
    await answerSignOut('/auth/csrf');
    expect(await out).toBe('refused');
    TestBed.inject(AuthStore).clear();
    await settle();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/signed-out'], {
      queryParams: { return: '/my/bookings' },
    });
  });

  it('lists upcoming and past with their words; only what can be cancelled has a button (AC-20.1, 20.5)', async () => {
    await render();
    await lists(
      pageOf([late, dst]),
      pageOf([
        booking('p1', 'Coil pots', '2027-01-02T15:00:00Z', { status: 'CANCELLED_BY_CUSTOMER' }),
        booking('p2', 'Tiles', '2027-01-01T15:00:00Z', { status: 'CANCELLED_BY_STAFF' }),
        booking('p3', 'Bowls', '2026-12-30T15:00:00Z', { status: 'CANCELLED_BY_STUDIO' }),
        booking('p4', 'Mugs', '2026-12-29T15:00:00Z', { attendance: 'ATTENDED' }),
        booking('p5', 'Vases', '2026-12-28T15:00:00Z', { attendance: 'NO_SHOW' }),
      ]),
    );
    expect(rows('coming-up')).toEqual(['Pinch pots', 'Glazing workshop']);
    expect(text()).toContain('Cancel online until Sat 13 Mar 2027, 9:00 AM EST');
    expect(text()).toContain('Too late to cancel online. To cancel, call the studio on (212) 555-0147.');
    for (const status of ['Cancelled by you', 'Cancelled by the studio', 'Class cancelled', 'Attended', 'No-show']) {
      expect(text()).toContain(status);
    }
    expect(buttons()).toHaveLength(1);
    expect(buttons()[0].getAttribute('aria-label')).toBe('Cancel booking: Glazing workshop, Sun 14 Mar');
  });

  it('ends the doubt about a booking its list shows, and keeps the others (R11)', async () => {
    await render();
    const lost = TestBed.inject(LostAnswers);
    const changes = ['book class-b1', 'book class-p1', 'join class-b1', 'book class-other'];
    for (const change of changes) lost.set('u1', change, true);
    await lists(
      pageOf([dst]),
      pageOf([booking('p1', 'Coil pots', '2027-01-02T15:00:00Z', { status: 'CANCELLED_BY_CUSTOMER' })]),
    );
    expect(changes.map((change) => lost.has('u1', change))).toEqual([false, true, true, true]);
  });

  it('says there are no bookings, with the schedule (AC-20.3)', async () => {
    await render();
    await lists(pageOf([]), pageOf([]));
    expect(text()).toContain('You have no bookings yet.');
    expect(element.querySelector('app-empty-state a')?.textContent?.trim()).toBe('See the schedule');
  });

  it('keeps the past list when nothing is coming up', async () => {
    await render();
    await lists(pageOf([]), pageOf([booking('p1', 'Coil pots', '2027-01-02T15:00:00Z')]));
    expect(text()).toContain('Nothing booked. See the schedule.');
    expect(rows('past')).toEqual(['Coil pots']);
  });

  it('shows older bookings page by page, and moves to the first new one', async () => {
    await render();
    const first = booking('p1', 'Coil pots', '2027-01-02T15:00:00Z');
    const older = booking('p2', 'Tiles', '2027-01-01T15:00:00Z');
    await lists(pageOf([]), pageOf([first], 0, 2));
    element.querySelector<HTMLButtonElement>('.more-button')?.click();
    await settle();
    await answer('scope=PAST&page=1', pageOf([older], 1, 2));
    await answer('scope=PAST&page=0', pageOf([first], 0, 2));
    await answer('/auth/me', ana);
    expect(rows('past')).toEqual(['Coil pots', 'Tiles']);
    expect(element.querySelector('.more-button')).toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe('Tiles');
  });

  it('cancels after the question, says it once by focus, and moves the row (AC-21.1)', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    buttons()[0].click();
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Cancel your booking for Glazing workshop on Sun 14 Mar?');
    // The safe choice takes focus when the dialog opens (checked in a real browser by e2e).
    expect(dialog()?.querySelector('[cdkfocusinitial]')?.textContent?.trim()).toBe('Keep my seat');
    await choose('Cancel booking');
    await answer('/auth/me', ana);
    await answer('/me/bookings/b1', dst);
    const after = { ...dst, status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false } as const;
    await answer('/me/bookings/b1/cancel', after);
    const outcome = element.querySelector('app-outcome') as HTMLElement;
    expect(document.activeElement).toBe(outcome);
    expect(outcome.textContent?.replace(/\s+/g, ' ')).toContain('Booking cancelled');
    expect(outcome.textContent).toContain('to book again while seats are left.');
    expect(rows('past')).toEqual(['Glazing workshop']);
    await lists(pageOf([]), pageOf([after]));
    expect(text()).toContain('Cancelled by you');
    expect(document.activeElement).toBe(element.querySelector('app-outcome'));
  });

  it('sends nothing for "Keep my seat"', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    buttons()[0].click();
    await settle();
    await choose('Keep my seat');
    backend.expectNone(() => true);
    expect(element.querySelector('app-outcome')).toBeNull();
  });

  it('puts a too-late refusal above its row, with the phone and no button left (AC-21.3)', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    buttons()[0].click();
    await settle();
    await choose('Cancel booking');
    await answer('/auth/me', ana);
    await answer('/me/bookings/b1', dst);
    await answer(
      '/me/bookings/b1/cancel',
      { type: 'x/too-late-to-cancel', title: 'x', status: 422, studioPhone: '(212) 555-0147' },
      422,
    );
    const outcome = element.querySelector('li[data-id="b1"] app-outcome') as HTMLElement;
    expect(outcome.textContent).toContain('Too late to cancel online. Please contact the studio.');
    expect(outcome.querySelector('a')?.getAttribute('href')).toBe('tel:2125550147');
    expect(document.activeElement).toBe(outcome);
    expect(buttons()).toHaveLength(0);
    backend.expectNone(() => true);
  });

  it('shows a load failure with the phone, and reads again on "Try again"', async () => {
    await render();
    await answer('scope=UPCOMING', {}, 500);
    expect(text()).toContain('We couldn’t load your bookings');
    expect(text()).toContain('(212) 555-0147');
    element.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    await settle();
    await lists(pageOf([dst]), pageOf([]));
    expect(rows('coming-up')).toEqual(['Glazing workshop']);
  });

  it('shows nothing of a list read for an account that is no longer signed in', async () => {
    await render();
    await answer('scope=UPCOMING', pageOf([dst]));
    await answer('scope=PAST', pageOf([]));
    await answer('/auth/me', { ...ana, id: 'u2', name: 'Ben Cole' });
    expect(text()).not.toContain('Glazing workshop');
    await lists(pageOf([]), pageOf([])).catch(() => undefined);
  });

  const pinch = booking('b3', 'Pinch pots', '2027-01-16T15:00:00Z');
  const gone = (mine: MyBooking) => ({ ...mine, status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false }) as const;
  const cancelFirst = async () => {
    buttons()[0].click();
    await settle();
    await choose('Cancel booking');
    await answer('/auth/me', ana);
  };
  const chips = () => [...element.querySelectorAll('app-status-chip')].map((chip) => chip.textContent?.trim());

  it('invites back to a class that is still ahead, from the outcome and the past title (D2)', async () => {
    await render();
    await lists(pageOf([pinch]), pageOf([]));
    await cancelFirst();
    await answer('/me/bookings/b3', pinch);
    await answer('/me/bookings/b3/cancel', gone(pinch));
    expect(text('app-outcome')).toContain('Changed your mind? See Pinch pots to book again while seats are left.');
    expect(text('app-outcome')).not.toContain('1 seat is free again.');
    expect(element.querySelector('app-outcome a')?.getAttribute('href')).toBe('/classes/class-b3');
    expect(element.querySelector('ol[aria-labelledby="past"] h3 a')?.getAttribute('href')).toBe('/classes/class-b3');
  });

  it('does not invite back to a class that has started or was cancelled (D2)', async () => {
    await render();
    const started = gone(booking('p1', 'Coil pots', '2027-01-04T14:00:00Z'));
    const off = gone(booking('p2', 'Tiles', '2027-01-20T15:00:00Z'));
    await lists(pageOf([]), pageOf([{ ...off, classInfo: { ...off.classInfo, status: 'CANCELLED' } }, started]));
    expect(rows('past')).toEqual(['Tiles', 'Coil pots']);
    expect(element.querySelector('ol[aria-labelledby="past"] h3 a')).toBeNull();
  });

  it('says of a past booking that its class is past, never "Booked" (D3), with the year (D7)', async () => {
    await render();
    await lists(
      pageOf([]),
      pageOf([booking('p1', 'Coil pots', '2027-01-04T14:00:00Z'), booking('p2', 'Tiles', '2026-12-30T15:00:00Z')]),
    );
    expect(chips()).toEqual([expect.stringContaining('Past class'), expect.stringContaining('Past class')]);
    expect(text('li[data-id="p2"] .meta')).toBe('2026, 10:00 AM – 12:00 PM EST');
  });

  it('says "Booked" of an upcoming booking, whatever year this device thinks it is (ADR-003)', async () => {
    vi.setSystemTime(new Date('2031-01-01T00:00:00Z'));
    await render();
    await lists(pageOf([pinch]), pageOf([]));
    expect(chips()).toEqual([expect.stringContaining('Booked')]);
  });

  it('claims neither "Booked" nor cancelled when that can’t be checked (D5)', async () => {
    await render();
    await lists(pageOf([pinch]), pageOf([]));
    await cancelFirst();
    await answer('/me/bookings/b3', pinch);
    (await take('/me/bookings/b3/cancel')).error(new ProgressEvent('error'));
    await settle();
    await answer('/me/bookings/b3', {}, 500);
    backend.match(() => true).forEach((request) => request.flush({}, { status: 500, statusText: 'x' }));
    await settle();
    expect(text('app-outcome')).toContain(
      'We couldn’t confirm whether your booking for Pinch pots on Sat 16 Jan was cancelled.',
    );
    expect(text('app-outcome')).toContain('Try again: we’ll check first.');
    expect(text('app-outcome')).toContain('Or call (212) 555-0147.');
    expect(chips()).toEqual([expect.stringContaining('Not checked')]);
  });

  it('does not say "no bookings yet" after a cancellation that leaves nothing (D6)', async () => {
    await render();
    await lists(pageOf([pinch]), pageOf([]));
    await cancelFirst();
    await answer('/me/bookings/b3', {}, 404);
    await answer('/auth/me', ana); // asked again before "not found" is believed (R2)
    await lists(pageOf([]), pageOf([]));
    expect(text()).toContain('Nothing booked. See the schedule.');
    expect(text()).not.toContain('You have no bookings yet.');
  });

  it('disables every cancel button while one cancellation is under way (R9)', async () => {
    await render();
    await lists(pageOf([pinch, dst]), pageOf([]));
    await cancelFirst();
    expect(buttons().map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    expect(buttons().map((button) => button.textContent?.trim())).toEqual(['Cancelling…', 'Cancel booking']);
    await answer('/me/bookings/b3', {}, 500);
    expect(buttons().map((button) => button.getAttribute('aria-disabled'))).not.toContain('true');
  });

  // US-20, US-27, US-28: waitlist places and the seats that came from them.
  describe('waitlist', () => {
    const place = (over: Partial<MyWaitlistEntry> = {}, startAt = '2027-01-16T15:00:00Z'): MyWaitlistEntry => ({
      id: 'e1',
      classInfo: { ...booking('w', 'Hand building', startAt).classInfo, id: 'class-w' },
      status: 'WAITING',
      position: 2,
      waitlistOpen: true,
      joinedAt: '2027-01-04T15:00:00Z',
      ...over,
    });
    const placeItem = (entry: MyWaitlistEntry): MyBookingItem => ({
      kind: 'WAITLIST_ENTRY',
      id: entry.id,
      classInfo: entry.classInfo,
      sortAt: entry.classInfo.startAt,
      waitlistEntry: entry,
    });
    const withPlaces = (...entries: MyWaitlistEntry[]): PageMyBookingItem => ({
      content: entries.map(placeItem),
      page: { number: 0, size: 20, totalElements: entries.length, totalPages: entries.length ? 1 : 0 },
    });
    const leaveButton = () => element.querySelector<HTMLButtonElement>('.leave-button');

    it('lists a place with its number, until when it is open, and how to leave it (AC-20.1)', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      expect(text()).toContain('Waitlist position 2');
      expect(text()).toContain('If a seat comes free before the waitlist closes, we book it for you and email you.');
      expect(text()).toContain('Can’t come any more? Leave the waitlist.');
      expect(text()).toContain('The waitlist closes Sat 16 Jan, 8:00 AM EST.');
      expect(leaveButton()?.getAttribute('aria-label')).toBe('Leave waitlist: Hand building, Sat 16 Jan');
      expect(text()).not.toContain('You have no bookings yet');
    });

    it('words ended places in the past list, and leaves out one that became a seat (AC-29.3)', async () => {
      await render();
      await lists(
        pageOf([booking('b9', 'Mugs', '2027-01-20T15:00:00Z', { source: 'PROMOTION' })]),
        withPlaces(
          place({ id: 'e2', status: 'LEFT', position: null }),
          place({ id: 'e3', status: 'NOT_PROMOTED', position: null }),
          place({ id: 'e4' }, '2027-01-02T15:00:00Z'),
          place({ id: 'e5', status: 'PROMOTED', position: null }),
        ),
      );
      expect(rows('past')).toHaveLength(3);
      expect(text()).toContain('Left the waitlist');
      expect(text().match(/Waitlist closed, no seat/g)).toHaveLength(2);
      expect(text()).toContain('You have a seat from the waitlist.');
      expect(text()).toContain('Cancel online until Tue 19 Jan 2027, 10:00 AM EST');
    });

    // ADR-003 (R6): hours or years wrong, both ways, the page says the same facts and keeps the way out.
    it.each([
      '2020-01-01T00:00:00Z',
      '2027-01-16T08:00:00Z',
      '2027-01-16T13:00:00Z',
      '2027-01-16T19:00:00Z',
      '2031-01-01T00:00:00Z',
    ])('keeps a waiting place and its way out on a device that thinks it is %s', async (now) => {
      vi.setSystemTime(new Date(now));
      await render();
      await lists(withPlaces(place()), pageOf([]));
      expect(text()).toContain('Waitlist position 2');
      expect(text()).toContain('After that, anyone can book a free seat on the class page.');
      expect(text()).not.toContain('Waitlist closed, no seat');
      expect(leaveButton()).not.toBeNull();
    });

    it('keeps nothing of one person when another signs in while leaving is asked', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      const other = TestBed.inject(AuthStore).refresh();
      await answer('/auth/me', { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' });
      await other;
      await vi.waitFor(() => expect(dialog()).toBeNull());
      expect(text()).not.toContain('Hand building');
      backend.expectNone((request) => request.url.includes('waitlist-entries'));
    });

    it('sends nothing when somebody else turns out to be signed in as the leaving is confirmed', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      const bens = { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' };
      await answer('/auth/me', bens);
      expect(text()).not.toContain('Hand building');
      backend.expectNone((request) => request.url.includes('waitlist-entries'));
      await answer('scope=UPCOMING', pageOf([]));
      await answer('scope=PAST', pageOf([]));
      await answer('/auth/me', bens);
      expect(text('app-outcome')).toContain('You’re now signed in as Ben Cole.');
      expect(text('app-outcome')).not.toContain('If you');
    });

    it('says whose place a next press would give up, where that account has one (D1)', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      const bens = { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' };
      await answer('/auth/me', bens);
      await answer('scope=UPCOMING', withPlaces(place({ id: 'e2' })));
      await answer('scope=PAST', pageOf([]));
      await answer('/auth/me', bens);
      expect(text('app-outcome')).toContain('If you leave now, Ben Cole’s place will be given up.');
    });

    it('asks, leaves, moves the row to the past and focuses what happened (AC-27.1)', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      expect(dialog()?.textContent).toContain('You’re number 2.');
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      await answer('waitlist-entries/e1', place());
      const left = place({ status: 'LEFT', position: null });
      await answer('waitlist-entries/e1/leave', left);
      await lists(withPlaces(), withPlaces(left));
      expect(rows('past')).toEqual(['Hand building']);
      expect(document.activeElement?.textContent).toContain('You left the waitlist for Hand building.');
      expect(document.activeElement?.querySelector('a')?.getAttribute('href')).toBe('/classes/class-w');
    });

    it('sends nothing when the number has changed since it was shown, and shows the new one', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      await answer('waitlist-entries/e1', place({ position: 1 }));
      expect(text('li[data-id="e1"]')).toContain('You’ve moved up');
      expect(text('li[data-id="e1"]')).toContain(
        'You’re now number 1 for Hand building on Sat 16 Jan, and still on the waitlist.',
      );
      expect(text('li[data-id="e1"]')).toContain('press Leave waitlist again.');
      expect(text('li[data-id="e1"]')).toContain('Waitlist position 1');
      backend.expectNone((request) => request.url.endsWith('/leave'));
    });

    // OI-L8 (R1): the seat may have been cancelled since on another device.
    it.each([
      ['has the seat', true],
      ['cancelled it since', false],
    ])('after "promoted" reads the class state: the person %s (OI-L8)', async (_, seated) => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      await answer('waitlist-entries/e1', place({ status: 'PROMOTED', position: null }));
      // Nothing is said before it is known.
      expect(element.querySelector('app-outcome')).toBeNull();
      const state = await take('class-states/class-w');
      state.flush({ classId: 'class-w', booking: seated ? booking('b9', 'x', '2027-01-16T15:00:00Z') : null });
      await settle();
      await answer('/auth/me', ana);
      const said = text('app-outcome');
      expect(said.includes('so you’re booked for Hand building')).toBe(seated);
      expect(said.includes('No longer on the waitlist')).toBe(!seated);
    });

    // R7: while the seat is read, nothing says there is nothing, and no button pretends to work.
    it('says it is checking the seat, not that there are no bookings', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      await answer('waitlist-entries/e1', place({ status: 'PROMOTED', position: null }));
      await take('class-states/class-w');
      expect(text()).not.toContain('You have no bookings yet');
      expect(text()).not.toContain('Nothing booked');
      expect(text()).toContain('Checking your seat…');
    });

    it('shows other rows’ buttons as waiting while the seat is read', async () => {
      await render();
      await lists(withPlaces(place(), place({ id: 'e2' }, '2027-01-18T15:00:00Z')), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      await answer('waitlist-entries/e1', place({ status: 'PROMOTED', position: null }));
      await take('class-states/class-w');
      expect(leaveButton()?.getAttribute('aria-disabled')).toBe('true');
    });

    it('names no button once the place has moved to the past (OI-L8)', async () => {
      await render();
      await lists(withPlaces(place()), pageOf([]));
      leaveButton()?.click();
      await settle();
      await choose('Leave waitlist');
      await answer('/auth/me', ana);
      const started = place({ position: 1 });
      await answer('waitlist-entries/e1', {
        ...started,
        classInfo: { ...started.classInfo, status: 'CANCELLED' },
      });
      expect(leaveButton()).toBeNull();
      expect(text()).not.toContain('press Leave waitlist');
    });

    // AC-20.1: whether the waitlist has closed is the server's word, whatever this device's clock says (ADR-003).
    it.each(['2020-01-01T00:00:00Z', '2031-01-01T00:00:00Z'])(
      'says that the waitlist has closed, with no button, on a device that thinks it is %s',
      async (now) => {
        vi.setSystemTime(new Date(now));
        await render();
        await lists(withPlaces(place({ waitlistOpen: false })), pageOf([]));
        expect(text()).toContain('The waitlist has closed. If a seat is free, anyone can book it on the class page.');
        expect(text()).not.toContain('The waitlist closes');
        expect(leaveButton()).toBeNull();
      },
    );

    it('shows the server’s closing time, not one worked out from the start', async () => {
      await render();
      const early = place();
      await lists(
        withPlaces({ ...early, classInfo: { ...early.classInfo, promotionCutoff: '2027-01-16T12:00:00Z' } }),
        pageOf([]),
      );
      expect(text()).toContain('The waitlist closes Sat 16 Jan, 7:00 AM EST.');
    });
  });

  // D1: the next press on this list is the new account's: it is said with the news, and then focused with it.
  it('says whose booking a next press would cancel, where that account has one', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    buttons()[0].click();
    await settle();
    await choose('Cancel booking');
    const bens = { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' };
    await answer('/auth/me', bens);
    expect(element.querySelector('app-outcome')).toBeNull(); // said once, when Ben’s list is there
    await answer('scope=UPCOMING', pageOf([booking('b3', 'Pinch pots', '2027-01-16T15:00:00Z')]));
    await answer('scope=PAST', pageOf([]));
    await answer('/auth/me', bens);
    expect(text('app-outcome')).toContain('If you cancel now, Ben Cole’s booking will be cancelled.');
    await vi.waitFor(() => expect(document.activeElement).toBe(element.querySelector('app-outcome')));
  });

  // ADR-009: the list's own person is named; after a refusal it is read again for whoever is signed in.
  it('names the list’s account on cancelling, and after a 409 discards the list', async () => {
    await render();
    await lists(pageOf([dst]), pageOf([]));
    buttons()[0].click();
    await settle();
    await choose('Cancel booking');
    await answer('/auth/me', ana);
    await answer('/me/bookings/b1', dst);
    const request = await take('/me/bookings/b1/cancel');
    expect(request.request.headers.get('X-Account-Id')).toBe('u1');
    request.flush({ type: 'x/different-account', title: 'x', status: 409 }, { status: 409, statusText: 'x' });
    await settle();
    const bens = { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' };
    await answer('/auth/me', bens);
    expect(rows('coming-up')).toEqual([]);
    await answer('scope=UPCOMING', pageOf([]));
    await answer('scope=PAST', pageOf([]));
    await answer('/auth/me', bens);
    expect(text()).not.toContain('Glazing workshop on');
    expect(text('app-outcome')).toContain('A different account is signed in');
    expect(text('app-outcome')).toContain('You’re now signed in as Ben Cole.');
    expect(text('app-outcome')).toContain('Nothing was cancelled.');
    // D1: nothing is offered to this account, so nothing is said of a next press.
    expect(text('app-outcome')).not.toContain('If you');
  });
});
