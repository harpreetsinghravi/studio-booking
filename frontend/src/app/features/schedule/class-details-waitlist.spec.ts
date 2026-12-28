import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { ClassDetails, CurrentUser, MyBooking, MyWaitlistEntry } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { LostAnswers } from '../../core/http/lost-answers';
import { StudioStore } from '../../core/studio/studio-store';
import { ClassDetailsPage } from './class-details-page';

const CLASS = '/api/v1/classes/c1';
const ME = '/api/v1/auth/me';
const STATE = '/api/v1/me/class-states/c1';
const JOIN = '/api/v1/me/waitlist-entries';
const ENTRY = '/api/v1/me/waitlist-entries/e1';
const LEAVE = '/api/v1/me/waitlist-entries/e1/leave';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const full = (over: Partial<ClassDetails> = {}): ClassDetails => ({
  id: 'c1',
  title: 'Pinch pots',
  description: 'Small pots.',
  startAt: '2027-01-16T15:00:00Z',
  startLocal: '2027-01-16T10:00',
  endAt: '2027-01-16T17:00:00Z',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 6,
  seatsLeft: 0,
  status: 'SCHEDULED',
  availability: 'FULL',
  waitlistOpen: true,
  priceUsd: '35.00',
  started: false,
  promotionCutoff: '2027-01-16T13:00:00Z',
  cancelByIfBookedNow: '2027-01-15T15:00:00Z',
  cancellableOnlineIfBookedNow: true,
  ...over,
});
const classInfo = {
  id: 'c1',
  title: 'Pinch pots',
  startAt: '2027-01-16T15:00:00Z',
  endAt: '2027-01-16T17:00:00Z',
  teacherName: 'Mira Chen',
  promotionCutoff: '2027-01-16T13:00:00Z',
  status: 'SCHEDULED' as const,
};
const entry = (position: number | null = 1, over: Partial<MyWaitlistEntry> = {}): MyWaitlistEntry => ({
  id: 'e1',
  classInfo,
  status: 'WAITING',
  position,
  waitlistOpen: true,
  joinedAt: '2027-01-04T15:00:00Z',
  ...over,
});
const promoted: MyBooking = {
  id: 'b1',
  classInfo,
  status: 'CONFIRMED',
  source: 'PROMOTION',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: '2027-01-16T13:00:00Z',
  cancellableOnline: true,
};
const state = (waitlistEntry: MyWaitlistEntry | null, booking: MyBooking | null = null) => ({
  classId: 'c1',
  booking,
  waitlistEntry,
});

const wait = () => new Promise((resolve) => setTimeout(resolve));

describe('ClassDetailsPage waitlist (SCR-02; US-19, US-26, US-27, US-28)', () => {
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<ClassDetailsPage>>;
  let element: HTMLElement;

  async function settle() {
    for (let round = 0; round < 3; round++) {
      await wait();
      TestBed.tick();
    }
  }
  async function take(url: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= backend.match(url)[0];
      expect(found, url).toBeDefined();
    });
    return found as TestRequest;
  }
  const answer = async (url: string, body: object | null, status = 200) => {
    (await take(url)).flush(body, { status, statusText: 'x' });
    await settle();
  };
  const refuse = (url: string, status: number, slug: string, extra: object = {}) =>
    answer(url, { type: `x/${slug}`, title: 'x', status, ...extra }, status);
  const lose = async (url: string) => {
    (await take(url)).error(new ProgressEvent('error'));
    await settle();
  };

  async function render(
    user: CurrentUser | null,
    mine: ReturnType<typeof state> = state(null),
    over: Partial<ClassDetails> = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Notifier, useValue: { error: vi.fn(), info: vi.fn() } },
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
    if (user) await answer(ME, user);
    else await answer(ME, { status: 401 }, 401);
    await signedIn;
    fixture = TestBed.createComponent(ClassDetailsPage);
    fixture.componentRef.setInput('id', 'c1');
    element = fixture.nativeElement;
    document.body.append(element);
    await answer(CLASS, full(over));
    if (user?.role === 'CUSTOMER') await answer(STATE, mine);
  }

  // "Now" decides whether the waitlist has closed; only the date is faked.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-04T15:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  const card = () => element.querySelector('aside');
  const text = () => card()?.textContent?.replace(/\s+/g, ' ') ?? '';
  const said = () => element.querySelector('aside [role=status]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const alert = () => element.querySelector('aside [role=alert]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (name: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('aside button')].find((b) => b.textContent?.trim() === name);
  const press = async (name: string) => {
    button(name)?.click();
    await settle();
  };
  const precheck = async (over: Partial<ClassDetails> = {}, user = ana) => {
    await answer(ME, user);
    await answer(CLASS, full(over));
  };
  const dialog = () => document.querySelector('mat-dialog-container');
  const choose = async (label: string) => {
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)?.click();
    await settle();
    await vi.waitFor(() => expect(dialog()).toBeNull());
  };

  it('reads the person’s own state when the answer to joining is empty', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await answer(JOIN, null, 201);
    await answer(STATE, state(entry(2)));
    await answer(ME, ana);
    expect(said()).toContain('You’re number 2 on the waitlist');
  });

  it('offers the waitlist of a full class with when it closes, and joins it (AC-26.1)', async () => {
    await render(ana);
    // What happens with a free seat stands before the button, in reading order (D1).
    const before = text().split('Join the waitlist')[0];
    expect(before).toContain('If a seat comes free, we book it for you. We don’t ask first; we email you.');
    expect(before).toContain('Seats go in the order people joined.');
    expect(before).toContain('You’ll see your number as soon as you join.');
    expect(before).toContain('Changed your mind? Leave the waitlist any time before then.');
    expect(before).toContain(
      'Once you have a seat, cancel online until Fri 15 Jan, 10:00 AM EST. If you get it after that, until Sat 16 Jan, 8:00 AM EST.',
    );
    expect(before).toContain('The waitlist closes Sat 16 Jan, 8:00 AM EST.');
    expect(element.querySelector('.jump')?.textContent).toBe('Class full: join the waitlist');
    await press('Join the waitlist');
    void press('Joining…'); // a second press does nothing
    await precheck();
    const request = await take(JOIN);
    expect(request.request.body).toEqual({ classId: 'c1' });
    request.flush(entry(1), { status: 201, statusText: 'x' });
    await settle();
    expect(said()).toContain('You’re number 1 on the waitlist');
    expect(said().match(/number 1/g)).toHaveLength(1);
    expect(text()).toContain('If a seat comes free, we book it for you and email you.');
    expect(text()).toContain('Can’t come any more? Leave the waitlist.');
    expect(button('Leave the waitlist')).toBeDefined();
    expect(button('Join the waitlist')).toBeUndefined();
    expect(document.activeElement?.id).toBe('seats');
    backend.expectNone(JOIN);
  });

  it('offers a visitor signing in, with the way back (AC-26.7)', async () => {
    await render(null);
    const link = element.querySelector('.account-action a');
    expect(link?.textContent?.trim()).toBe('Sign in to join the waitlist');
    expect(link?.getAttribute('href')).toBe('/sign-in?return=%2Fclasses%2Fc1');
  });

  it('gives a late booker only the one time to cancel by (D1)', async () => {
    await render(ana, state(null), { cancellableOnlineIfBookedNow: false });
    expect(text()).toContain('Once you have a seat, cancel online until Sat 16 Jan, 8:00 AM EST.');
    expect(text()).not.toContain('If you get it after that');
  });

  it('shows a waiting customer their number once, the rule, the way out, and no way to book (AC-27.1)', async () => {
    await render(ana, state(entry(2)));
    expect(text().match(/[Nn]umber 2/g)).toHaveLength(1);
    expect(text()).toContain('You’re number 2 on the waitlist');
    expect(text().split('Leave the waitlist Leave')[0]).toContain(
      'If a seat comes free, we book it for you and email you.',
    );
    expect(text()).toContain('Can’t come any more? Leave the waitlist.');
    expect(button('Join the waitlist')).toBeUndefined();
    expect(button('Book a seat')).toBeUndefined();
    expect(element.querySelector('.jump')?.textContent).toBe('You’re on the waitlist');
  });

  it('says that it has closed, with no way to join (RULE-08)', async () => {
    await render(ana, state(null), { waitlistOpen: false });
    expect(text()).toContain(
      'The waitlist for this class has closed. If a seat comes free, you can still book it here.',
    );
    expect(button('Join the waitlist')).toBeUndefined();
  });

  // ADR-003: the device's clock decides nothing. Hours and years wrong, both ways, the page says what the server says.
  describe.each([
    ['right', '2027-01-04T15:00:00Z'],
    ['hours slow', '2027-01-16T08:00:00Z'],
    ['hours fast', '2027-01-16T19:00:00Z'],
    ['years slow', '2020-01-01T00:00:00Z'],
    ['years fast', '2030-01-01T00:00:00Z'],
  ])('with a clock that is %s', (_, now) => {
    beforeEach(() => vi.setSystemTime(new Date(now)));

    it('keeps an open place open, with the way to leave it', async () => {
      await render(ana, state(entry(1)));
      expect(text()).toContain('You’re number 1 on the waitlist');
      expect(button('Leave the waitlist')).toBeDefined();
      expect(text()).not.toContain('has closed');
      expect(element.querySelector('.jump')?.textContent).toBe('You’re on the waitlist');
    });

    it('calls a place beside a free seat closed, and offers the seat (D3)', async () => {
      await render(ana, state(entry(1)), { waitlistOpen: false, seatsLeft: 1, availability: 'AVAILABLE' });
      expect(text()).toContain('The waitlist has closed and you didn’t get a seat from it.');
      expect(text()).toContain('One is free now, and anyone can book it.');
      expect(button('Leave the waitlist')).toBeUndefined();
      expect(button('Book a seat')).toBeDefined();
    });

    it('calls a place on a full class with a closed waitlist closed', async () => {
      await render(ana, state(entry(1)), { waitlistOpen: false });
      expect(text()).toContain('The waitlist has closed and you didn’t get a seat from it.');
      expect(text()).toContain('If a seat comes free, you can still book it here.');
      expect(button('Leave the waitlist')).toBeUndefined();
      expect(button('Join the waitlist')).toBeUndefined();
    });
  });

  it('does not let the waitlist be joined while a booking is being sent (R8)', async () => {
    await render(ana, state(null), { seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false });
    await press('Book a seat');
    // Full by the read before sending, and the booking goes out all the same: the server refuses it.
    await precheck();
    const booking = await take('/api/v1/me/bookings');
    expect(button('Join the waitlist')?.getAttribute('aria-disabled')).toBe('true');
    await press('Join the waitlist');
    backend.expectNone(ME);
    booking.flush(
      { type: 'x/class-full', title: 'x', status: 409, waitlistOpen: true },
      { status: 409, statusText: 'x' },
    );
    await settle();
    await answer(CLASS, full());
    expect(button('Join the waitlist')?.getAttribute('aria-disabled')).not.toBe('true');
  });

  const booked: MyBooking = { ...promoted, source: 'SELF' };
  /** Leaving, when the read before sending finds the place already over. */
  const leaveEnded = async (found: MyWaitlistEntry | null) => {
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    if (found) await answer(ENTRY, found);
    else {
      await refuse(ENTRY, 404, 'not-found');
      await answer(ME, ana); // asked again before "not there" is believed (R2)
    }
    backend.expectNone(LEAVE);
  };
  const over: [string, MyWaitlistEntry | null][] = [
    ['had been left', entry(null, { status: 'LEFT' })],
    ['had ended', entry(null, { status: 'NOT_PROMOTED' })],
    ['is gone', null],
    ['had become a seat', entry(null, { status: 'PROMOTED' })],
  ];

  it.each(over)('shows a booking made elsewhere when the place %s (R7)', async (_, found) => {
    await render(ana, state(entry(1)));
    await leaveEnded(found);
    await answer(STATE, state(null, booked));
    await answer(ME, ana);
    await answer(CLASS, full());
    expect(button('Cancel booking')).toBeDefined();
    expect(button('Join the waitlist')).toBeUndefined();
  });

  it.each(over)('drops the old place when the person can’t be read after it %s (R7)', async (_, found) => {
    await render(ana, state(entry(1)));
    await leaveEnded(found);
    await refuse(STATE, 500, 'internal-error');
    await answer(CLASS, full());
    expect(text()).not.toContain('You’re number 1 on the waitlist');
    expect(button('Leave the waitlist')).toBeUndefined();
    // After "You have a seat" the waitlist isn't offered on a guess.
    if (found?.status === 'PROMOTED') expect(button('Join the waitlist')).toBeUndefined();
  });

  it('says that a seat came from the waitlist (US-28)', async () => {
    await render(ana, state(null, promoted));
    expect(text()).toContain('You have a seat from the waitlist.');
    expect(text()).toContain('Cancel online until Sat 16 Jan 2027, 8:00 AM EST.');
    expect(element.querySelector('.jump')?.textContent).toBe('You have a seat');
  });

  it.each([
    [409, 'seats-available', 'A seat is free now. Book it instead.'],
    [422, 'waitlist-closed', 'The waitlist for this class has closed.'],
    [422, 'class-started', 'This class has already started.'],
    [422, 'class-cancelled', 'This class has been cancelled.'],
  ])('says why it was refused: %i %s (AC-26.3, AC-26.5)', async (status, slug, message) => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await refuse(JOIN, status, slug);
    await answer(CLASS, full(slug === 'seats-available' ? { seatsLeft: 1, availability: 'AVAILABLE' } : {}));
    if (slug === 'seats-available') {
      // Good news, said politely and once (D5).
      expect(said()).toContain('A seat has just come free');
      expect(said()).toContain('You weren’t added to the waitlist. Book the seat now if you want it.');
      expect(alert()).toBe('');
      expect(button('Book a seat')).toBeDefined();
    } else expect(alert()).toContain(message);
  });

  it('offers to book when the read before sending finds a free seat: nothing is sent (AC-26.3)', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck({ seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false });
    backend.expectNone(JOIN);
    expect(said()).toContain('A seat has just come free');
    expect(button('Book a seat')).toBeDefined();
  });

  it('shows the place when the server says there is one already (AC-26.6)', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await refuse(JOIN, 409, 'already-waiting');
    await answer(STATE, state(entry(3)));
    await answer(ME, ana);
    await answer(CLASS, full());
    expect(said()).toContain('You’re already on the waitlist for this class.');
    expect(said()).toContain('You’re number 3 on the waitlist.');
    expect(said()).toContain('If a seat comes free, we book it for you and email you.');
  });

  it('says a failed join once, on the card: no global message beside it', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await refuse(JOIN, 503, 'busy');
    expect(alert()).toContain('The booking system is busy, so you weren’t added.');
    expect(TestBed.inject(Notifier).error).not.toHaveBeenCalled();
  });

  it('after a lost answer reads the place back and says so', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await lose(JOIN);
    await answer(STATE, state(entry(1)));
    await answer(ME, ana);
    expect(said()).toContain('You’re number 1 on the waitlist');
    expect(said()).toContain('That took longer than usual, but you’re on the list.');
  });

  it('never sends a join again blindly after a lost answer', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck();
    await lose(JOIN);
    await lose(STATE);
    expect(alert()).toContain('We can’t check the waitlist right now.');
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(entry(1)));
    await answer(ME, ana);
    backend.expectNone(JOIN);
    expect(said()).toContain('You’re number 1 on the waitlist');
  });

  it('ends the doubt about a join when its own read shows the place, not otherwise (R11)', async () => {
    const lost = new LostAnswers();
    TestBed.configureTestingModule({ providers: [{ provide: LostAnswers, useValue: lost }] });
    lost.set('u1', 'join c1', true);
    lost.set('u1', 'book c1', true);
    await render(ana, state(entry(1)));
    expect(lost.has('u1', 'join c1')).toBe(true); // not before it is known whose read it was (R1)
    await answer(ME, ana);
    expect([lost.has('u1', 'join c1'), lost.has('u1', 'book c1')]).toEqual([false, true]);
  });

  it.each([
    ['another account is signed in', 200],
    ['nobody can say who is', 500],
  ])('keeps the doubt when its own read shows a place and %s (R1)', async (_, status) => {
    const lost = new LostAnswers();
    TestBed.configureTestingModule({ providers: [{ provide: LostAnswers, useValue: lost }] });
    lost.set('u1', 'join c1', true);
    await render(ana, state(entry(1)));
    await answer(ME, status === 200 ? ben : {}, status);
    expect(lost.has('u1', 'join c1')).toBe(true);
    if (status === 200) await answer(STATE, state(null));
  });

  it('shows a changed class before joining it', async () => {
    await render(ana);
    await press('Join the waitlist');
    await precheck({ startAt: '2027-01-16T16:00:00Z' });
    backend.expectNone(JOIN);
    expect(alert()).toContain('This class has changed');
    expect(alert()).toContain('You haven’t joined the waitlist.');
  });

  it('sends nothing for somebody else who has signed in', async () => {
    await render(ana);
    await press('Join the waitlist');
    await answer(ME, ben);
    await answer(STATE, state(null));
    backend.expectNone(JOIN);
    expect(alert()).toContain('You’re now signed in as Ben Cole.');
    expect(alert()).toContain('Nothing was changed.');
    expect(alert().match(/different account/g)).toHaveLength(1);
  });

  it('offers the waitlist after "just filled up" while it is open (AC-19.2), and not after (AC-19.3)', async () => {
    await render(ana, state(null), { seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false });
    await press('Book a seat');
    await answer(ME, ana);
    await answer(CLASS, full({ seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false }));
    await refuse('/api/v1/me/bookings', 409, 'class-full', { waitlistOpen: true });
    await answer(CLASS, full());
    expect(alert()).toContain('This class has just filled up.');
    expect(button('Join the waitlist')).toBeDefined();
  });

  it('asks before leaving, with the safe answer first, and says once that it was left (AC-27.1)', async () => {
    await render(ana, state(entry(2)));
    await press('Leave the waitlist');
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Leave the waitlist for Pinch pots on Sat 16 Jan?');
    expect(dialog()?.textContent).toContain('You’re number 2.');
    await choose('Keep my place');
    backend.expectNone(() => true);
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(2));
    await answer(LEAVE, entry(null, { status: 'LEFT' }));
    await answer(CLASS, full());
    expect(said()).toContain('You left the waitlist for Pinch pots.');
    expect(said()).toContain('If you join again, you go to the end of the list.');
    expect(button('Join the waitlist')).toBeDefined();
  });

  it('says a failed leaving once, on the card: no global message beside it', async () => {
    await render(ana, state(entry(2)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(2));
    await refuse(LEAVE, 500, 'internal-error');
    await answer(ENTRY, entry(2));
    await answer(ME, ana);
    // The request may still take effect: no claim that it failed (R11).
    expect(alert()).toContain('We’re not sure yet');
    expect(alert()).toContain('You still show as number 2 on the waitlist for Pinch pots');
    expect(alert()).toContain('Try again: we’ll check first.');
    expect(alert()).not.toContain('couldn’t take you off');
    expect(TestBed.inject(Notifier).error).not.toHaveBeenCalled();
  });

  it('shows the seat when one came free before the leaving was sent', async () => {
    await render(ana, state(entry(1)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(null, { status: 'PROMOTED' }));
    await answer(STATE, state(null, promoted));
    await answer(ME, ana);
    await answer(CLASS, full());
    backend.expectNone(LEAVE);
    expect(alert()).toContain('A seat came free before you left the waitlist, so you’re booked for Pinch pots');
    expect(button('Cancel booking')).toBeDefined();
  });

  it('offers the waitlist again when the seat from it has been cancelled since (N6)', async () => {
    await render(ana, state(entry(1)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(null, { status: 'PROMOTED' }));
    await answer(CLASS, full());
    await answer(STATE, state(null));
    await answer(ME, ana);
    expect(alert()).toContain('No longer on the waitlist');
    expect(text()).not.toContain('You have a seat');
    expect(button('Join the waitlist')).toBeDefined();
  });

  it.each([
    ['full', full()],
    ['with a free seat', full({ seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false })],
  ])(
    'offers nothing beside "You have a seat" while its read runs or after it failed: class %s (R12)',
    async (_, now) => {
      await render(ana, state(entry(1)));
      await press('Leave the waitlist');
      await choose('Leave waitlist');
      await answer(ME, ana);
      await answer(ENTRY, entry(null, { status: 'PROMOTED' }));
      await answer(CLASS, now);
      const nothingOffered = () => {
        expect(alert()).toContain('You have a seat');
        expect(text()).not.toContain('If a seat comes free');
        expect(text()).not.toContain('Free to cancel');
        expect(button('Join the waitlist')).toBeUndefined();
        expect(button('Book a seat')).toBeUndefined();
      };
      nothingOffered();
      await refuse(STATE, 500, 'internal-error');
      nothingOffered();
      expect(text()).toContain('See my bookings');
    },
  );

  // OI-L8: the class started while the page stood open. The button goes; no message may name it.
  it('names no "Leave the waitlist" button once the class has started (OI-L8)', async () => {
    await render(ana, state(entry(2)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(1));
    await answer(CLASS, full({ waitlistOpen: false, started: true }));
    expect(button('Leave the waitlist')).toBeUndefined();
    expect(alert()).toContain('You’ve moved up');
    expect(alert()).not.toContain('press Leave');
    expect(alert()).not.toContain('Try again');
    expect(element.querySelector('[role="alert"] a[href="/my/bookings"]')).toBeNull();
  });

  // D1: once the waitlist has closed, "you're still on it" and "you didn't get a seat" contradict each other.
  it.each([
    ['moved up', entry(1)],
    ['the class changed', entry(1, { classInfo: { ...classInfo, startAt: '2027-01-17T15:00:00Z' } })],
  ])('keeps only the closed note, with the focus, when leaving found %s and it has closed', async (_, now) => {
    await render(ana, state(entry(2)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, now);
    await answer(CLASS, full({ waitlistOpen: false }));
    const note = element.querySelector<HTMLElement>('.closed-place');
    expect(note?.textContent).toContain('The waitlist has closed and you didn’t get a seat from it.');
    expect(alert()).toBe('');
    expect(text()).not.toContain('still on the waitlist');
    expect(text()).not.toContain('My bookings');
    expect(document.activeElement).toBe(note);
  });

  it('names the button while it is there (OI-L8)', async () => {
    await render(ana, state(entry(2)));
    await press('Leave the waitlist');
    await choose('Leave waitlist');
    await answer(ME, ana);
    await answer(ENTRY, entry(1));
    await answer(CLASS, full());
    expect(alert()).toContain('press Leave the waitlist again.');
    expect(alert()).not.toContain('My bookings');
  });

  it('never says "not on the waitlist" after a join that was never answered, on the next press too', async () => {
    await render(ana);
    await press('Join the waitlist');
    await answer(ME, ana);
    await answer(CLASS, full());
    await lose(JOIN);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await answer(CLASS, full());
    await refuse(JOIN, 503, 'busy');
    expect(alert()).toContain('We’re not sure yet');
    expect(alert()).not.toContain('weren’t added');
  });

  // R1
  it('is not sure after a lost join, when the next try is refused', async () => {
    await render(ana);
    await press('Join the waitlist');
    await answer(ME, ana);
    await answer(CLASS, full());
    await lose(JOIN);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await answer(CLASS, full({ waitlistOpen: false }));
    expect(alert()).toContain('We’re not sure yet');
    expect(alert()).toContain('can’t say whether your earlier try added you.');
    expect(alert()).not.toContain('Not on the waitlist');
  });
});
