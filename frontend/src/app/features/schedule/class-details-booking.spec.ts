import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { ClassDetails, CurrentUser, MyBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { ClassDetailsPage } from './class-details-page';

const CLASS = '/api/v1/classes/c1';
const ME = '/api/v1/auth/me';
const STATE = '/api/v1/me/class-states/c1';
const BOOK = '/api/v1/me/bookings';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const details = (over: Partial<ClassDetails> = {}): ClassDetails => ({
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
  ...over,
});
const booking: MyBooking = {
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
  status: 'CONFIRMED',
  source: 'SELF',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: '2027-01-15T15:00:00Z',
  cancellableOnline: true,
};
const state = (mine: MyBooking | null) => ({ classId: 'c1', booking: mine, waitlistEntry: null });

const wait = () => new Promise((resolve) => setTimeout(resolve));

describe('ClassDetailsPage booking (SCR-02; US-18, US-19)', () => {
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<ClassDetailsPage>>;
  let element: HTMLElement;
  let router: Router;
  const notifier = { error: vi.fn(), info: vi.fn() };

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
  const refuse = (url: string, status: number, slug: string) =>
    answer(url, { type: `x/${slug}`, title: 'x', status }, status);
  const lose = async (url: string) => {
    (await take(url)).error(new ProgressEvent('error'));
    await settle();
  };

  async function render(user: CurrentUser, mine: MyBooking | null = null, over: Partial<ClassDetails> = {}) {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Notifier, useValue: notifier },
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
    await answer(ME, user);
    await signedIn;
    fixture = TestBed.createComponent(ClassDetailsPage);
    fixture.componentRef.setInput('id', 'c1');
    element = fixture.nativeElement;
    document.body.append(element);
    await answer(CLASS, details(over));
    if (user.role === 'CUSTOMER') await answer(STATE, state(mine));
  }

  afterEach(() => document.body.replaceChildren());

  const text = () => element.querySelector('aside')?.textContent?.replace(/\s+/g, ' ') ?? '';
  /** The status region's text, spaces collapsed but non-breaking ones kept. */
  const said = () => element.querySelector('aside [role=status]')?.textContent?.replace(/[ \n]+/g, ' ') ?? '';
  const alert = () => element.querySelector('aside [role=alert]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const heading = () => element.querySelector('aside [role=alert] h3')?.textContent;
  const button = () => element.querySelector<HTMLButtonElement>('.book-button');
  const named = (name: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('aside button')].find((b) => b.textContent?.trim() === name);
  const press = async (name = 'Book a seat') => {
    named(name)?.click();
    await settle();
  };
  /** The two reads before a booking is sent: who is signed in, and the class as it is now. */
  const precheck = async (over: Partial<ClassDetails> = {}, user = ana) => {
    await answer(ME, user);
    await answer(CLASS, details(over));
  };
  const sent = () => backend.match(BOOK);

  it('books: confirms, says where the email went and reads the seats again (AC-18.1)', async () => {
    await render(ana);
    await press();
    await precheck();
    const request = await take(BOOK);
    expect(request.request.body).toEqual({ classId: 'c1' }); // AC-18.8: no customer field
    expect(button()?.textContent?.trim()).toBe('Booking…');
    button()?.click(); // AC-18.7: inert while pending
    await settle();
    backend.expectNone(BOOK);
    backend.expectNone(ME);
    request.flush(booking, { status: 201, statusText: 'x' });
    await answer(CLASS, details({ seatsLeft: 0, availability: 'FULL' }));
    expect(element.querySelector('[role=status]')?.textContent).toContain('Your seat is confirmed');
    expect(said()).toContain('Pinch pots, Sat\u00a016\u00a0Jan, 10:00\u00a0AM\u00a0EST. Pay $35 at the studio.');
    expect(said()).toContain('We’ve emailed the details to ana@example.com.');
    expect(said()).toContain('Cancel online until Fri\u00a015\u00a0Jan 2027, 10:00\u00a0AM\u00a0EST.');
    expect(element.querySelector('aside a[href="/my/bookings"]')?.textContent).toBe('See my bookings');
    // No chip repeating it, and no "Full" shouted at the person who has the last seat.
    expect(element.querySelector('aside app-status-chip')).toBeNull();
    expect(element.querySelector('aside app-seat-indicator')).toBeNull();
    expect(text()).not.toContain('This class is full.');
    expect(button()).toBeNull();
    expect(document.activeElement?.id).toBe('seats');
  });

  it('shows a class that is already booked as booked, with cancelling and a way to the list', async () => {
    await render(ana, booking);
    expect(text()).toContain('Booked');
    expect(text()).toContain('Cancel online until Fri 15 Jan 2027, 10:00 AM EST.');
    expect(said().trim()).toBe(''); // what was there on arrival is not announced
    expect(element.querySelector('aside button')?.textContent?.trim()).toBe('Cancel booking');
    expect(element.querySelector('aside a[href="/my/bookings"]')).not.toBeNull();
    expect(element.querySelector('.jump')?.textContent).toBe('You’ve booked this class');
  });

  it('says it is too late, not until when, for a booking past its cancel-by time', async () => {
    await render(ana, { ...booking, cancellableOnline: false });
    expect(text()).toContain('Too late to cancel online. Please call the studio on (212) 555-0147.');
    expect(text()).not.toContain('Cancel online until');
  });

  it('leaves out the price in the confirmation of a class that has none', async () => {
    await render(ana, null, { priceUsd: null });
    await press();
    await precheck({ priceUsd: null });
    await answer(BOOK, booking, 201);
    await answer(CLASS, details({ priceUsd: null }));
    expect(said()).toContain('Your seat is confirmed');
    expect(said()).not.toContain('Pay ');
  });

  it('asks first when the booking could not be cancelled online, and "Go back" sends nothing (AC-18.4)', async () => {
    await render(ana, null, { cancellableOnlineIfBookedNow: false });
    expect(text()).toContain('this booking can’t be cancelled online');
    await press('Book anyway');
    await precheck({ cancellableOnlineIfBookedNow: false });
    expect(sent()).toHaveLength(0);
    expect(document.activeElement?.id).toBe('confirm-question');
    await press('Go back');
    expect(document.activeElement).toBe(button());
    await press('Book anyway');
    await precheck({ cancellableOnlineIfBookedNow: false });
    await press('Yes, book this seat');
    await precheck({ cancellableOnlineIfBookedNow: false });
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(text()).toContain('Your seat is confirmed');
  });

  it('asks first when the cancel-by time passed while the page was open (FR-32)', async () => {
    await render(ana);
    await press();
    await precheck({ cancellableOnlineIfBookedNow: false });
    expect(sent()).toHaveLength(0);
    expect(named('Yes, book this seat')).toBeDefined();
  });

  it.each([
    [
      'class-full',
      409,
      { seatsLeft: 0, availability: 'FULL' as const },
      'Class full',
      'This class has just filled up.',
    ],
    ['class-started', 422, { started: true }, 'Not booked', 'This class has already started.'],
    [
      'class-cancelled',
      422,
      { status: 'CANCELLED' as const, availability: 'CANCELLED' as const },
      'Not booked',
      'This class has been cancelled.',
    ],
  ])('says why it was refused: %s (AC-19.2, AC-18.5, AC-18.6)', async (slug, status, after, title, message) => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, status, slug);
    await answer(CLASS, details(after));
    expect(heading()).toBe(title);
    expect(alert()).toContain(`${message} You haven’t been booked.`);
    expect(!!element.querySelector('aside app-status-chip')).toBe(slug === 'class-cancelled');
    expect(button()).toBeNull();
    expect(text()).not.toContain('This class is full.');
    expect(element.querySelector('aside a[href="/"]')?.textContent).toBe('See other classes');
    expect(named('Join the waitlist')).toBeUndefined();
  });

  it.each([
    ['class-started', 422],
    ['class-cancelled', 422],
    ['class-full', 409],
  ])('shows no free seat beside a refusal (%s) when the class can’t be read again', async (slug, status) => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, status, slug);
    await lose(CLASS);
    expect(text()).not.toContain('1 seat left');
    expect(button()).toBeNull();
  });

  it('shows the booking when the server says there is one already (AC-18.2)', async () => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, 409, 'already-booked');
    await answer(STATE, state(booking));
    await answer(ME, ana);
    expect(text()).toContain('You’re already booked for this class.');
    expect(text()).toContain('Booked');
    expect(button()).toBeNull();
  });

  it.each([
    ['busy', 503, 'The booking system is busy, so your seat wasn’t booked. Try again in a moment.'],
    ['bad-request', 400, 'Something went wrong, so your seat wasn’t booked.'],
  ])('keeps the button and its focus after %s, and one press sends once more', async (slug, status, message) => {
    await render(ana);
    button()?.focus();
    await press();
    await precheck();
    await refuse(BOOK, status, slug);
    expect(heading()).toBe('Not booked');
    expect(alert()).toContain(message);
    expect(text()).not.toContain('Free to cancel'); // nothing between the problem and "Try again"
    expect(notifier.error).not.toHaveBeenCalled();
    expect(button()?.textContent?.trim()).toBe('Try again');
    expect(document.activeElement).toBe(button());
    await press('Try again');
    await precheck();
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(text()).toContain('Your seat is confirmed');
  });

  it('names nobody else when a refusal can’t be explained because the session can’t be read (R8)', async () => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, 403, 'forbidden');
    await refuse(ME, 500, 'internal-error');
    expect(heading()).toBe('Not booked');
    expect(text()).not.toContain('different account');
  });

  it('names the member of staff who has signed in when a booking is refused for that (R8)', async () => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, 403, 'forbidden');
    await answer(ME, { ...ben, role: 'TEACHER' });
    expect(alert()).toContain('You’re now signed in as Ben Cole.');
  });

  it('brings what went wrong into view, and the focus with it when the button has no room (D12, Q4)', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await render(ana);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: -50, bottom: 80 } as DOMRect);
    button()?.focus();
    await press();
    await precheck();
    await refuse(BOOK, 503, 'busy');
    expect(document.activeElement?.textContent).toBe('Not booked');
    expect(scroll).toHaveBeenLastCalledWith({ block: 'start' });
    vi.restoreAllMocks();
  });

  it('says the warning with the question, also when the cut-off passed meanwhile (AC-18.4, Q2)', async () => {
    await render(ana);
    await press();
    await precheck({ cancellableOnlineIfBookedNow: false });
    const asked = document.activeElement;
    const name = (asked?.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => element.querySelector(`#${id}`)?.textContent?.replace(/\s+/g, ' '))
      .join(' ');
    expect(asked?.getAttribute('role')).toBe('group');
    // In the name: NVDA doesn't say the description of a group.
    expect(name).toMatch(/this booking can’t be cancelled online.*Book Pinch pots/);
  });

  it('announces progress only when booking takes a moment, never after the outcome (Q1)', async () => {
    await render(ana);
    const spy = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await press();
    await precheck();
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(spy).not.toHaveBeenCalled();
  });

  it('announces a booking that takes long, once', async () => {
    await render(ana);
    const spy = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await press();
    await precheck();
    const request = await take(BOOK);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledExactlyOnceWith('Booking your seat…', 'polite'));
    request.flush(booking, { status: 201, statusText: 'x' });
    await answer(CLASS, details());
    expect(spy).toHaveBeenLastCalledWith('', 'polite');
  });

  it('reads the seats again when another tab has booked (Q3)', async () => {
    await render(ana, null, { seatsLeft: 2 });
    await press();
    await precheck({ seatsLeft: 2 });
    await refuse(BOOK, 409, 'already-booked');
    await answer(STATE, state(booking));
    await answer(ME, ana);
    await answer(CLASS, details({ seatsLeft: 1 }));
    expect(text()).toContain('You’re already booked for this class.');
    expect(text()).toContain('1 seat left');
  });

  it('says "Class not found" and nothing else when the class was deleted meanwhile (Q5)', async () => {
    await render(ana);
    button()?.focus();
    await press();
    await answer(ME, ana);
    await refuse(CLASS, 404, 'not-found');
    await refuse(CLASS, 404, 'not-found');
    expect(sent()).toHaveLength(0);
    expect(element.textContent).not.toContain('Not booked');
    expect(document.activeElement?.tagName).toBe('H1');
    expect(document.activeElement?.textContent).toContain('Class not found');
  });

  it('says that it isn’t known when the person was signed out before the answer came (Q6)', async () => {
    await render(ana);
    await press();
    await precheck();
    const request = await take(BOOK);
    const reread = TestBed.inject(AuthStore).refresh();
    await refuse(ME, 401, 'session-ended');
    await reread;
    await settle();
    expect(heading()).toBe('You’ve been signed out');
    expect(alert()).toContain('We couldn’t confirm whether your seat was booked.');
    request.flush(booking, { status: 201, statusText: 'x' });
    await settle();
    expect(text()).not.toContain('ana@example.com');
    expect(document.activeElement?.id).toBe('seats');
  });

  it.each([
    ['the time', { startAt: '2027-01-16T23:00:00Z', endAt: '2027-01-17T01:00:00Z' }, 'Sat 16 Jan, 6:00 PM'],
    ['the price', { priceUsd: '40.00' }, 'The price is $40.'],
    ['the title', { title: 'Coil pots' }, 'It’s now Coil pots'],
  ])('shows a class whose %s has changed before it books it (Q7)', async (_what, over, message) => {
    await render(ana);
    await press();
    await precheck(over);
    expect(sent()).toHaveLength(0);
    expect(heading()).toBe('This class has changed');
    expect(alert()).toContain(message);
    expect(alert()).toContain('You haven’t been booked.');
    await press();
    await precheck(over);
    await answer(BOOK, booking, 201);
    await answer(CLASS, details(over));
    expect(text()).toContain('Your seat is confirmed');
  });

  describe('an answer that was lost, then a question (R9, R10)', () => {
    /** A press without an answer, no booking found, and "Try again" with the class as `over` says it is by now. */
    async function lostThen(over: Partial<ClassDetails>) {
      await render(ana);
      await press();
      await precheck();
      await lose(BOOK);
      await answer(STATE, state(null));
      await answer(ME, ana);
      expect(heading()).toBe('We’re not sure yet');
      await press('Try again');
      await answer(ME, ana);
      await answer(STATE, state(null));
      await answer(ME, ana);
      await answer(CLASS, details(over));
    }

    it('reads back again after "Yes" to the late-booking question, and sends nothing when it is booked', async () => {
      await lostThen({ cancellableOnlineIfBookedNow: false });
      await press('Yes, book this seat');
      await answer(ME, ana);
      await answer(STATE, state(booking));
      await answer(ME, ana);
      await answer(CLASS, details());
      expect(sent()).toHaveLength(0);
      expect(text()).toContain('Your seat is booked');
    });

    it('still isn’t sure after "Go back"', async () => {
      await lostThen({ cancellableOnlineIfBookedNow: false });
      await press('Go back');
      expect(heading()).toBe('We’re not sure yet');
    });

    it('doesn’t say "not booked" about a changed class', async () => {
      await lostThen({ priceUsd: '40.00' });
      expect(heading()).toBe('This class has changed');
      expect(alert()).toContain('We can’t see a booking for you yet.');
      expect(alert()).not.toContain('You haven’t been booked.');
    });
  });

  it('reads a lost answer back and says it is booked', async () => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    await answer(STATE, state(booking));
    await answer(ME, ana);
    await answer(CLASS, details());
    expect(text()).toContain('Your seat is booked');
    expect(sent()).toHaveLength(0);
  });

  it('after a lost answer with no booking found, checks again before sending', async () => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    await answer(STATE, state(null));
    await answer(ME, ana);
    expect(heading()).toBe('We’re not sure yet');
    expect(alert()).toContain('We lost the connection while booking. We can’t see a booking for you yet.');
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(booking)); // it did arrive after all
    await answer(ME, ana);
    await answer(CLASS, details());
    expect(sent()).toHaveLength(0);
    expect(text()).toContain('Your seat is booked');
  });

  it('sends nothing while a lost answer cannot be checked', async () => {
    await render(ana);
    await press();
    await precheck();
    await answer(BOOK, null, 500);
    await lose(STATE);
    expect(alert()).toContain('Something went wrong while booking. We can’t check your bookings right now.');
    await press('Try again');
    await answer(ME, ana);
    await lose(STATE);
    expect(sent()).toHaveLength(0);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await answer(CLASS, details());
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(text()).toContain('Your seat is confirmed');
  });

  it('books nothing for another account that has signed in meanwhile', async () => {
    await render(ana);
    await press();
    await answer(ME, ben);
    await answer(STATE, state(null));
    expect(sent()).toHaveLength(0);
    expect(alert()).toContain('You haven’t been booked.');
    expect(alert()).toContain('You’re now signed in as Ben Cole. If you book now, the seat will be for Ben Cole.');
    expect(text()).not.toContain('the earlier try');
    expect(button()?.textContent?.trim()).toBe('Book a seat');
  });

  it('says the earlier try is unsettled when the account changes after a lost answer', async () => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await press('Try again');
    await answer(ME, ben);
    await answer(STATE, state(null));
    expect(alert()).toContain('We couldn’t confirm whether the earlier try booked a seat for the other account.');
    // The doubt first, then the invitation (SCR-02).
    expect(alert()).toMatch(/earlier try booked a seat.*You’re now signed in as Ben Cole/s);
  });

  it('promises the new account no seat where it can’t book one', async () => {
    await render(ana);
    await press();
    await answer(ME, ben);
    await answer(STATE, state(booking));
    expect(alert()).toContain('You’re now signed in as Ben Cole.');
    expect(alert()).not.toContain('If you book now');
  });

  /** Another tab signs in and this one re-reads who is signed in (session-return). */
  const signInAsBen = async () => {
    const reread = TestBed.inject(AuthStore).refresh();
    await answer(ME, ben);
    await reread;
  };
  const nothingOfAna = () => {
    expect(said().trim()).toBe('');
    expect(text()).not.toContain('ana@example.com');
    expect(element.querySelector('aside app-status-chip')).toBeNull();
    expect(alert()).toContain('You’re now signed in as Ben Cole. If you book now, the seat will be for Ben Cole.');
    expect(button()?.textContent?.trim()).toBe('Book a seat');
  };

  it('keeps and shows nothing of the first person when the account changes while the booking is sent', async () => {
    await render(ana);
    await press();
    await precheck();
    const request = await take(BOOK);
    await signInAsBen();
    const bens = await take(STATE);
    request.flush(booking, { status: 201, statusText: 'x' });
    await settle();
    expect(bens.cancelled).toBe(false);
    bens.flush(state(null));
    await settle();
    nothingOfAna();
    expect(alert()).toContain('We couldn’t confirm whether the earlier try booked a seat for the other account.');
  });

  it('sends nothing when the account changes while the class is read again', async () => {
    await render(ana);
    await press();
    await answer(ME, ana);
    const reread = await take(CLASS);
    await signInAsBen();
    await answer(STATE, state(null));
    reread.flush(details());
    await settle();
    expect(sent()).toHaveLength(0);
    nothingOfAna();
    expect(text()).not.toContain('the earlier try');
  });

  it('keeps nothing of the first person when the account changes while the booking is read back', async () => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    const readBack = await take(STATE);
    await signInAsBen();
    await answer(STATE, state(null));
    readBack.flush(state(booking));
    await settle();
    await answer(ME, ben); // asked again after the read-back (ADR-009)
    nothingOfAna();
  });

  it('ignores "Go back" once the answer to the question is being sent', async () => {
    await render(ana, null, { cancellableOnlineIfBookedNow: false });
    await press('Book anyway');
    await precheck({ cancellableOnlineIfBookedNow: false });
    await press('Yes, book this seat');
    await press('Go back');
    expect(named('Booking…')).toBeDefined();
    await precheck({ cancellableOnlineIfBookedNow: false });
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(said()).toContain('Your seat is confirmed');
  });

  it('offers no seat to someone who is booked already, even when the booking can’t be read', async () => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, 409, 'already-booked');
    await lose(STATE);
    expect(said()).toContain('You’re already booked for this class.');
    expect(element.querySelector('aside button')).toBeNull();
    expect(text()).not.toContain('Free to cancel');
    expect(element.querySelector('.jump')?.textContent).toBe('You’ve booked this class');
  });

  it('goes to the signed-out page, with the way back, when the session has ended', async () => {
    await render(ana);
    await press();
    await refuse(ME, 401, 'unauthenticated');
    expect(sent()).toHaveLength(0);
    expect(router.navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
  });

  it('moves no focus and throws nothing when the page is left before the answer', async () => {
    await render(ana);
    await press();
    await precheck();
    const request = await take(BOOK);
    fixture.destroy();
    request.flush(booking, { status: 201, statusText: 'x' });
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it('offers a teacher nothing to book, and reads no booking state', async () => {
    await render({ ...ana, id: 't1', role: 'TEACHER' });
    expect(element.querySelector('aside button')).toBeNull();
    expect(text()).not.toContain('Sign in to book');
    expect(element.querySelector('aside h2')?.textContent).not.toContain('Book ');
    backend.expectNone(STATE);
  });

  it('offers no button while it can’t tell whether the class is booked already, and reads again', async () => {
    await render(ana);
    // Read again for the other account, and this time the read fails.
    const auth = TestBed.inject(AuthStore);
    const switched = auth.refresh();
    await answer(ME, ben);
    await switched;
    await refuse(STATE, 503, 'unavailable');
    expect(text()).toContain('We couldn’t check whether you’ve already booked this class.');
    expect(button()).toBeNull();
    await press('Try again');
    await answer(STATE, state(null));
    expect(button()).not.toBeNull();
  });

  describe('cancelling from the class page (US-21)', () => {
    const MINE = '/api/v1/me/bookings/b1';
    const dialog = () => document.querySelector('mat-dialog-container');
    const ask = async () => {
      named('Cancel booking')?.click();
      await settle();
    };
    const choose = async (label: string) => {
      [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)?.click();
      await settle();
      await vi.waitFor(() => expect(dialog()).toBeNull());
    };
    const cancelled: MyBooking = { ...booking, status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false };

    it('asks, cancels, says a seat is free and offers booking again (AC-21.1, AC-21.5)', async () => {
      await render(ana, booking);
      await ask();
      expect(dialog()?.querySelector('h2')?.textContent).toBe('Cancel your booking for Pinch pots on Sat 16 Jan?');
      await choose('Cancel booking');
      await answer(ME, ana);
      await answer(MINE, booking);
      await answer(`${MINE}/cancel`, cancelled);
      await answer(CLASS, details({ seatsLeft: 2 }));
      expect(said()).toContain('Booking cancelled');
      expect(said()).not.toContain('If someone was waiting');
      expect(text()).toContain('2 seats left of 6');
      expect(document.activeElement?.id).toBe('seats');
      expect(button()?.textContent?.trim()).toBe('Book a seat');

      await press();
      await precheck({ seatsLeft: 2 });
      await answer(BOOK, booking, 201);
      await answer(CLASS, details({ seatsLeft: 1 }));
      expect(said()).toContain('Your seat is confirmed');
      expect(said()).not.toContain('Booking cancelled');
    });

    it('says a refusal as an alert and takes the button away (AC-21.3)', async () => {
      await render(ana, booking);
      await ask();
      await choose('Cancel booking');
      await answer(ME, ana);
      await answer(MINE, booking);
      await refuse(`${MINE}/cancel`, 422, 'too-late-to-cancel');
      await answer(CLASS, details());
      expect(alert()).toContain('Too late to cancel online. Please contact the studio.');
      expect(alert()).toContain('(212) 555-0147');
      expect(named('Cancel booking')).toBeUndefined();
    });

    it('keeps the button, focused, after a failure', async () => {
      await render(ana, booking);
      await ask();
      await choose('Cancel booking');
      await answer(ME, ana);
      await answer(MINE, booking);
      await refuse(`${MINE}/cancel`, 503, 'busy');
      expect(alert()).toContain('was not cancelled');
      expect(document.activeElement).toBe(named('Cancel booking'));
    });

    it('after a 409 for a different account reads the person’s state anew, the same person too', async () => {
      await render(ana, booking);
      await ask();
      await choose('Cancel booking');
      await answer(ME, ana);
      await answer(MINE, booking);
      await refuse(`${MINE}/cancel`, 409, 'different-account');
      await answer(ME, ana);
      await answer(STATE, state(booking));
      await answer(CLASS, details());
      expect(alert()).toContain('was not cancelled');
    });

    it('doesn’t tell the next person "you haven’t been booked" about a booking that was made', async () => {
      await render(ana);
      await press();
      await precheck();
      await answer(BOOK, booking, 201);
      await answer(CLASS, details());
      await signInAsBen();
      await answer(STATE, state(null));
      expect(alert()).toContain('You’re now signed in as Ben Cole.');
      expect(alert()).not.toContain('You haven’t been booked.');
    });

    it('sends nothing for "Keep my seat"', async () => {
      await render(ana, booking);
      await ask();
      await choose('Keep my seat');
      backend.expectNone(ME);
      backend.expectNone(`${MINE}/cancel`);
    });
  });

  // D1: cancelling met another account; the card then offers that account a press of its own, and says so.
  it.each([
    ['a seat to book', state(null), 'If you book now, the seat will be for Ben Cole.'],
    ['a booking of their own', state(booking), 'If you cancel now, Ben Cole’s booking will be cancelled.'],
  ])('after a cancellation met another account with %s', async (_, bens, sentence) => {
    await render(ana, booking);
    await press('Cancel booking');
    element.ownerDocument.querySelectorAll<HTMLButtonElement>('mat-dialog-container button').forEach((button) => {
      if (button.textContent?.trim() === 'Cancel booking') button.click();
    });
    await settle();
    await answer(ME, ben);
    await answer(STATE, bens);
    expect(alert()).toContain('Nothing was cancelled.');
    expect(alert()).toContain(sentence);
  });

  // R1: the same after cancelling: what is read again is kept only if it is still this person's.
  it('shows another account’s state under no one else’s name after a refused cancellation', async () => {
    await render(ana, booking);
    await press('Cancel booking');
    element.ownerDocument.querySelectorAll<HTMLButtonElement>('mat-dialog-container button').forEach((button) => {
      if (button.textContent?.trim() === 'Cancel booking') button.click();
    });
    await settle();
    await answer(ME, ana);
    await answer('/api/v1/me/bookings/b1', booking);
    await refuse('/api/v1/me/bookings/b1/cancel', 409, 'different-account');
    await refuse(ME, 500, 'internal-error');
    await answer(CLASS, details());
    await answer(STATE, state(null));
    await answer(ME, ben);
    await answer(STATE, state(null));
    expect(alert()).toContain('You’re now signed in as Ben Cole.');
  });

  // R11: the page's own read ends the doubt when it shows the seat or the place, and only then.
  it.each([
    ['keeps the doubt when the read shows no seat', null, true],
    ['ends the doubt when the read shows the seat', booking, false],
  ])('%s', async (_, mine, doubt) => {
    const lost = new LostAnswers();
    TestBed.configureTestingModule({ providers: [{ provide: LostAnswers, useValue: lost }] });
    lost.set('u1', 'book c1', true);
    await render(ana, mine);
    if (mine) await answer(ME, ana); // whose read it was, asked before the doubt ends (R1)
    expect(lost.has('u1', 'book c1')).toBe(doubt);
  });

  // R1: a refusal after a press that got no answer does not say that nothing was booked.
  it.each(['class-full', 'class-cancelled'])('is not sure after a lost answer, then %s', async (slug) => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(null));
    await answer(ME, ana);
    await answer(CLASS, details());
    await refuse(BOOK, 409, slug);
    await answer(CLASS, details({ seatsLeft: 0, availability: 'FULL' }));
    expect(heading()).toBe('We’re not sure yet');
    expect(alert()).toContain('can’t say whether your earlier try made one.');
    expect(alert()).not.toContain('You haven’t been booked.');
  });
});
