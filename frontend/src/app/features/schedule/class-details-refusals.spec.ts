import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { ClassDetails, CurrentUser, MyBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { LostAnswers } from '../../core/http/lost-answers';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { ClassDetailsPage } from './class-details-page';

const CLASS = '/api/v1/classes/c1';
const ME = '/api/v1/auth/me';
const STATE = '/api/v1/me/class-states/c1';
const BOOK = '/api/v1/me/bookings';
const JOIN = '/api/v1/me/waitlist-entries';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const open: ClassDetails = {
  id: 'c1',
  title: 'Pinch pots',
  description: 'Small pots.',
  startAt: '2027-01-16T15:00:00Z',
  startLocal: '2027-01-16T10:00',
  endAt: '2027-01-16T17:00:00Z',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 6,
  seatsLeft: 1,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
  priceUsd: '35.00',
  started: false,
  promotionCutoff: '2027-01-16T13:00:00Z',
  cancelByIfBookedNow: '2027-01-15T15:00:00Z',
  cancellableOnlineIfBookedNow: true,
};
const full: ClassDetails = { ...open, seatsLeft: 0, availability: 'FULL', waitlistOpen: true };
const booking: MyBooking = {
  id: 'b1',
  classInfo: {
    id: 'c1',
    title: 'Pinch pots',
    startAt: open.startAt,
    endAt: open.endAt,
    teacherName: 'Mira Chen',
    promotionCutoff: open.promotionCutoff,
    status: 'SCHEDULED',
  },
  status: 'CONFIRMED',
  source: 'SELF',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: '2027-01-15T15:00:00Z',
  cancellableOnline: true,
};
const nothing = { classId: 'c1', booking: null, waitlistEntry: null };

describe('ClassDetailsPage: the account check and the limits (SCR-02; ADR-009, AC-18.10, AC-26.10)', () => {
  let backend: HttpTestingController;
  let element: HTMLElement;
  let router: Router;

  async function settle() {
    for (let round = 0; round < 3; round++) {
      await new Promise((resolve) => setTimeout(resolve));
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
  const answer = async (url: string, body: object | null, status = 200, headers: Record<string, string> = {}) => {
    (await take(url)).flush(body, { status, statusText: 'x', headers });
    await settle();
  };
  const refuse = (url: string, status: number, slug: string, headers: Record<string, string> = {}) =>
    answer(url, { type: `x/${slug}`, title: 'x', status }, status, headers);
  const lose = async (url: string) => {
    (await take(url)).error(new ProgressEvent('error'));
    await settle();
  };

  const alert = () => element.querySelector('aside [role=alert]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const heading = () => element.querySelector('aside [role=alert] h3')?.textContent?.trim();
  const button = (name: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('aside button')].find((b) => b.textContent?.trim() === name);
  const press = async (name: string) => {
    button(name)?.click();
    await settle();
  };

  let shown: ClassDetails;
  async function render(item: ClassDetails = open) {
    shown = item;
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
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const signedIn = TestBed.inject(AuthStore).refresh();
    await answer(ME, ana);
    await signedIn;
    const fixture = TestBed.createComponent(ClassDetailsPage);
    fixture.componentRef.setInput('id', 'c1');
    element = fixture.nativeElement;
    document.body.append(element);
    await answer(CLASS, item);
    await answer(STATE, nothing);
  }
  afterEach(() => document.body.replaceChildren());

  /** The press and the two reads before anything is sent. */
  async function pressThrough(name: string) {
    await press(name);
    await answer(ME, ana);
    await answer(CLASS, shown);
  }

  const actions = [
    {
      name: 'booking',
      item: open,
      button: 'Book a seat',
      url: BOOK,
      notDone: 'You haven’t been booked.',
      failed: ['Not booked', 'Something went wrong, so your seat wasn’t booked.'],
      lost: 'We couldn’t confirm whether your seat was booked.',
    },
    {
      name: 'joining',
      item: full,
      button: 'Join the waitlist',
      url: JOIN,
      notDone: 'Nothing was changed.',
      failed: ['Not on the waitlist', 'Something went wrong, so you weren’t added.'],
      lost: 'We couldn’t confirm whether you joined the waitlist.',
    },
  ] as const;

  describe.each(actions)('$name', (action) => {
    const send = async () => {
      await render(action.item);
      await pressThrough(action.button);
    };

    it('names the account the page was showing on the request', async () => {
      await send();
      const request = await take(action.url);
      expect(request.request.headers.get('X-Account-Id')).toBe('u1');
    });

    it('says whose account it is now, and reads that person’s data (someone else)', async () => {
      await send();
      await refuse(action.url, 409, 'different-account');
      await answer(ME, ben);
      await answer(STATE, nothing);
      await answer(CLASS, action.item);
      expect(heading()).toBe('A different account is signed in');
      expect(alert()).toContain('You’re now signed in as Ben Cole.');
      expect(alert()).toContain(action.notDone);
      expect(alert()).not.toContain('couldn’t confirm');
      backend.expectNone(action.url); // never sent again by itself
    });

    it('leads to the signed-out page when nobody is signed in', async () => {
      await send();
      await refuse(action.url, 409, 'different-account');
      await refuse(ME, 401, 'unauthenticated');
      expect(router.navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
    });

    it.each([
      ['is back', 200],
      ['can’t be read', 500],
    ])('says that nothing was done when the same person %s, and reads anew', async (_, status) => {
      await send();
      await refuse(action.url, 409, 'different-account');
      await answer(ME, status === 200 ? ana : { status }, status);
      await answer(STATE, nothing);
      await answer(ME, status === 200 ? ana : { status }, status);
      await answer(CLASS, action.item);
      expect([heading(), alert()]).toEqual([action.failed[0], expect.stringContaining(action.failed[1])]);
      expect(button('Try again')).toBeDefined();
    });

    // R1: a 409 whose question gets no answer. What is read next may already be the other account's.
    const doubted = async () => {
      await send();
      await lose(action.url);
      await answer(STATE, nothing);
      await answer(ME, ana);
      await press('Try again');
      await answer(ME, ana);
      await answer(STATE, nothing);
      await answer(ME, ana);
      await answer(CLASS, action.item);
      await refuse(action.url, 409, 'different-account');
      await refuse(ME, 500, 'internal-error');
      await answer(STATE, { classId: 'c1', booking, waitlistEntry: null });
    };
    const lostDoubt = () => TestBed.inject(LostAnswers).has('u1', action.name === 'booking' ? 'book c1' : 'join c1');

    it('shows another account nothing under the old name when the 409’s question got no answer (R1)', async () => {
      await doubted();
      await answer(ME, ben);
      await answer(STATE, nothing);
      await answer(CLASS, action.item);
      expect(heading()).toBe('A different account is signed in');
      expect(element.querySelector('aside app-status-chip')).toBeNull();
      expect(lostDoubt()).toBe(true);
    });

    it('keeps the doubt and shows nothing read when nobody can say whose it is (R1)', async () => {
      await doubted();
      await refuse(ME, 500, 'internal-error');
      await answer(CLASS, action.item);
      expect(element.querySelector('aside app-status-chip')).toBeNull();
      expect(button('Cancel booking')).toBeUndefined();
      expect(lostDoubt()).toBe(true);
    });

    it('drops what a read-back found when it can’t tell who is signed in', async () => {
      await send();
      await lose(action.url);
      await answer(STATE, { classId: 'c1', booking, waitlistEntry: null });
      await refuse(ME, 500, 'internal-error');
      expect(heading()).toBe('We’re not sure yet');
      expect(element.querySelector('aside app-status-chip')).toBeNull();
    });

    it('says it isn’t known when nobody is signed in after a read-back', async () => {
      await send();
      await lose(action.url);
      await answer(STATE, nothing);
      await refuse(ME, 401, 'unauthenticated');
      expect(alert()).toContain(action.lost);
    });

    it('keeps the doubt for the next press when the refusal of a different account follows a lost answer', async () => {
      await send();
      await lose(action.url);
      await answer(STATE, nothing);
      await answer(ME, ana);
      await press('Try again');
      await answer(ME, ana);
      await answer(STATE, nothing);
      await answer(ME, ana);
      await answer(CLASS, action.item);
      await refuse(action.url, 409, 'different-account');
      await answer(ME, ben);
      await answer(STATE, nothing);
      await answer(CLASS, action.item);
      expect(alert()).toContain('couldn’t confirm whether');
      expect(alert()).not.toContain(action.notDone);
    });

    // SCR-17: a session that ends while an action is under way is said differently from one that ends on an idle page.
    it('marks a session that ends while it is under way', async () => {
      await send();
      await refuse(action.url, 401, 'session-ended');
      expect(TestBed.inject(AuthStore).endedDuringAction()).toBe(true);
    });
  });

  // D1: whoever a next press would act for is named, and only where that account is offered a press.
  describe('after another account signs in', () => {
    const forBen = async (item: ClassDetails, press_: string, url: string, mine: object, then: ClassDetails = item) => {
      await render(item);
      await pressThrough(press_);
      await refuse(url, 409, 'different-account');
      await answer(ME, ben);
      await answer(STATE, mine);
      await answer(CLASS, then);
    };
    const entry = { id: 'e1', classInfo: booking.classInfo, status: 'WAITING', position: 1, waitlistOpen: true };

    it.each([
      ['booking, the seat free', open, 'Book a seat', BOOK, nothing, 'If you book now, the seat will be for Ben Cole.'],
      ['joining', full, 'Join the waitlist', JOIN, nothing, 'If you join now, the place will be for Ben Cole.'],
      [
        'joining, with a booking there',
        full,
        'Join the waitlist',
        JOIN,
        { ...nothing, booking },
        'If you cancel now, it’s Ben Cole’s booking that is cancelled.',
      ],
      [
        'joining, with a place there',
        full,
        'Join the waitlist',
        JOIN,
        { ...nothing, waitlistEntry: entry },
        'If you leave now, it’s Ben Cole’s place that is given up.',
      ],
    ])('says whom the next press is for: %s', async (_, item, name, url, mine, sentence) => {
      await forBen(item, name, url, mine);
      expect(alert()).toContain(`You’re now signed in as Ben Cole. ${sentence}`);
    });

    it('says it of joining once a class that was being booked is full', async () => {
      await forBen(open, 'Book a seat', BOOK, nothing, full);
      expect(alert()).toContain('If you join now, the place will be for Ben Cole.');
    });

    it('says nothing of a next press where that account has none', async () => {
      const closed = { ...full, waitlistOpen: false };
      await forBen(full, 'Join the waitlist', JOIN, nothing, closed);
      expect(alert()).toContain('You’re now signed in as Ben Cole.');
      expect(alert()).not.toContain('If you');
    });
  });

  it.each(actions)('offers "Try again" without pressing for it over the limit: $name (D3)', async (action) => {
    await render(action.item);
    expect(button(action.button)?.classList).toContain('mat-mdc-unelevated-button');
    await pressThrough(action.button);
    await refuse(action.url, 429, 'rate-limited', { 'Retry-After': '60' });
    expect(button('Try again')?.classList).toContain('mat-mdc-outlined-button');
  });

  it('doesn’t mark a session that ends on an idle page', async () => {
    await render();
    const auth = TestBed.inject(AuthStore);
    const reread = auth.refresh();
    await refuse(ME, 401, 'session-ended');
    await reread;
    expect(auth.endedDuringAction()).toBe(false);
  });

  it.each([
    ['720', 'Try again in 12 minutes, or call (212) 555-0147.'],
    ['7200', 'Try again in about 2 hours, or call (212) 555-0147.'],
    [null, 'Try again in 15 minutes, or call (212) 555-0147.'],
  ])('says when the next booking is possible after 429 with Retry-After %s (AC-18.10)', async (wait, sentence) => {
    await render();
    await pressThrough('Book a seat');
    await refuse(BOOK, 429, 'rate-limited', wait ? { 'Retry-After': wait } : {});
    expect(heading()).toBe('Not booked');
    expect(alert()).toContain('You’ve booked very often in a short time, so your seat wasn’t booked. ' + sentence);
    expect(document.activeElement).not.toBe(document.body);
    // "Try again" sends again.
    await pressThrough('Try again');
    await answer(BOOK, booking, 201);
  });

  it('says the same of joining (AC-26.10)', async () => {
    await render(full);
    await pressThrough('Join the waitlist');
    await refuse(JOIN, 429, 'rate-limited', { 'Retry-After': '90' });
    expect(heading()).toBe('Not on the waitlist');
    expect(alert()).toContain(
      'You’ve joined waitlists very often in a short time, so you’re not on this one. Try again in 2 minutes, or call (212) 555-0147.',
    );
    expect(button('Try again')).toBeDefined();
  });

  it.each(actions)('takes the proxy’s 429 for a plain failure: $name', async (action) => {
    await render(action.item);
    await pressThrough(action.button);
    await answer(action.url, null, 429);
    expect(alert()).toContain(action.failed[1]);
    expect(alert()).not.toContain('very often');
  });

  it.each(actions)('does not say "not done" about the limit after a lost answer: $name', async (action) => {
    await render(action.item);
    await pressThrough(action.button);
    await lose(action.url);
    await answer(STATE, nothing);
    await answer(ME, ana);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, nothing);
    await answer(ME, ana);
    await answer(CLASS, action.item);
    await refuse(action.url, 429, 'rate-limited', { 'Retry-After': '60' });
    expect(heading()).toBe('We’re not sure yet');
    expect(alert()).toContain('very often in a short time.');
    expect(alert()).toContain('can’t say whether your earlier try');
    expect(alert()).not.toContain('wasn’t booked');
    expect(alert()).not.toContain('not on this one');
  });
});
