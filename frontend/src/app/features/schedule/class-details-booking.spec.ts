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
    expect(element.querySelector('[role=status]')?.textContent).toContain('Seat confirmed');
    expect(text()).toContain('We’ve emailed the details to ana@example.com.');
    expect(text()).toContain('Booked');
    expect(text()).toContain('To cancel, call the studio on (212) 555-0147.');
    expect(text()).not.toContain('This class is full.');
    expect(button()).toBeNull();
    expect(document.activeElement?.id).toBe('seats');
  });

  it('shows a class that is already booked as booked, with nothing to press', async () => {
    await render(ana, booking);
    expect(text()).toContain('Booked');
    expect(element.querySelector('aside button')).toBeNull();
    expect(element.querySelector('.jump')?.textContent).toBe('You’ve booked this class');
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
    expect(text()).toContain('Seat confirmed');
  });

  it('asks first when the cancel-by time passed while the page was open (FR-32)', async () => {
    await render(ana);
    await press();
    await precheck({ cancellableOnlineIfBookedNow: false });
    expect(sent()).toHaveLength(0);
    expect(named('Yes, book this seat')).toBeDefined();
  });

  it.each([
    ['class-full', 409, { seatsLeft: 0, availability: 'FULL' as const }, 'This class has just filled up.'],
    ['class-started', 422, { started: true }, 'This class has already started.'],
    [
      'class-cancelled',
      422,
      { status: 'CANCELLED' as const, availability: 'CANCELLED' as const },
      'This class has been cancelled.',
    ],
  ])('says why it was refused: %s (AC-19.2, AC-18.5, AC-18.6)', async (slug, status, after, message) => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, status, slug);
    await answer(CLASS, details(after));
    expect(element.querySelector('aside [role=alert]')?.textContent?.trim()).toBe(message);
    expect(button()).toBeNull();
    expect(text()).not.toContain('This class is full.');
    expect(element.querySelector('aside a[href="/"]')?.textContent).toBe('See other classes');
    expect(text().toLowerCase()).not.toContain('waitlist');
  });

  it('shows the booking when the server says there is one already (AC-18.2)', async () => {
    await render(ana);
    await press();
    await precheck();
    await refuse(BOOK, 409, 'already-booked');
    await answer(STATE, state(booking));
    expect(text()).toContain('You’re already booked for this class.');
    expect(text()).toContain('Booked');
    expect(button()).toBeNull();
  });

  it.each([
    ['busy', 503, 'The booking system is busy, so your seat wasn’t booked. Try again in a moment.'],
    ['bad-request', 400, 'We couldn’t complete that. Your booking has not been changed.'],
  ])('keeps the button and its focus after %s, and one press sends once more', async (slug, status, message) => {
    await render(ana);
    button()?.focus();
    await press();
    await precheck();
    await refuse(BOOK, status, slug);
    expect(element.querySelector('aside [role=alert]')?.textContent).toContain(message);
    expect(notifier.error).not.toHaveBeenCalled();
    expect(button()?.textContent?.trim()).toBe('Try again');
    expect(document.activeElement).toBe(button());
    await press('Try again');
    await precheck();
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(text()).toContain('Seat confirmed');
  });

  it('reads a lost answer back and says it is booked', async () => {
    await render(ana);
    await press();
    await precheck();
    await lose(BOOK);
    await answer(STATE, state(booking));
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
    expect(text()).toContain('We found no booking yet.');
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(booking)); // it did arrive after all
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
    expect(text()).toContain('We couldn’t confirm whether your seat was booked.');
    await press('Try again');
    await answer(ME, ana);
    await lose(STATE);
    expect(sent()).toHaveLength(0);
    await press('Try again');
    await answer(ME, ana);
    await answer(STATE, state(null));
    await answer(CLASS, details());
    await answer(BOOK, booking, 201);
    await answer(CLASS, details());
    expect(text()).toContain('Seat confirmed');
  });

  it('books nothing for another account that has signed in meanwhile', async () => {
    await render(ana);
    await press();
    await answer(ME, ben);
    await answer(STATE, state(null));
    expect(sent()).toHaveLength(0);
    expect(text()).toContain('This browser is now signed in as Ben Cole.');
    expect(button()?.textContent?.trim()).toBe('Book a seat');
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
});
