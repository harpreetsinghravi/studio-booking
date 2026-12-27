import { BreakpointObserver } from '@angular/cdk/layout';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { client } from '../../api/client.gen';
import type { CurrentUser, Roster, RosterBooking, RosterWaitlistEntry } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { RosterWaitlist } from './components/roster-waitlist';
import { RosterPage } from './roster-page';

const mira: CurrentUser = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
const jo: CurrentUser = { ...mira, id: 's2', name: 'Jo Park', email: 'jo@example.com' };

const booking = (id: string, name: string, over: Partial<RosterBooking> = {}): RosterBooking => ({
  bookingId: id,
  customer: { id: `c-${id}`, name, email: `${id}@example.com`, phone: null },
  bookedAt: '2027-01-04T15:00:00Z',
  source: 'SELF',
  attendance: null,
  ...over,
});
const waiting = (
  id: string,
  position: number,
  name: string,
  over: Partial<RosterWaitlistEntry> = {},
): RosterWaitlistEntry => ({
  entryId: id,
  position,
  customer: { id: `c-${id}`, name, email: `${id}@example.com`, phone: null },
  joinedAt: '2027-01-05T15:00:00Z',
  source: 'SELF',
  ...over,
});

const ana = booking('b1', 'Ana Ruiz');
const ben = booking('b2', 'Ben Cole');

/** Sat 16 Jan 2027, 10:00 AM in the studio; the window ends on Sat 23 Jan at the same time. */
const WINDOW = { opensAt: '2027-01-16T15:00:00Z', closesAt: '2027-01-23T15:00:00Z' };
const roster = (bookings: RosterBooking[], info: Partial<Roster['classInfo']> = {}, open = false): Roster => ({
  classInfo: {
    id: 'k1',
    title: 'Pinch pots',
    startAt: '2027-01-16T15:00:00Z',
    startLocal: '2027-01-16T10:00',
    durationMinutes: 120,
    teacherName: 'Mira Chen',
    promotionCutoff: '2027-01-16T13:00:00Z',
    capacity: 6,
    confirmedCount: bookings.length,
    waitingCount: 0,
    status: 'SCHEDULED',
    started: open,
    priceUsd: '35.00',
    ...info,
  },
  bookings,
  attendanceWindow: { ...WINDOW, open },
});
const pageOf = (content: RosterWaitlistEntry[], number = 0, totalPages = content.length ? 1 : 0) => ({
  content,
  page: { number, size: 100, totalElements: content.length, totalPages },
});
const problem = (slug: string, status: number, over: object = {}) => ({
  type: `x/${slug}`,
  title: 'x',
  status,
  ...over,
});

const ROSTER = '/api/v1/staff/classes/k1/roster';
const WAITLIST = '/api/v1/staff/classes/k1/waitlist?';
const SEARCH = '/api/v1/staff/customers';
const BOOK = '/api/v1/staff/classes/k1/bookings';
const JOIN = '/api/v1/staff/classes/k1/waitlist-entries';
const MARK = '/api/v1/staff/bookings/b1/attendance';
const ME = '/api/v1/auth/me';

describe('SCR-13 and SCR-14 (US-32, US-33, US-24)', () => {
  let backend: HttpTestingController;
  let element: HTMLElement;
  const notifier = { success: vi.fn(), error: vi.fn(), announce: vi.fn(), info: vi.fn() };

  async function settle() {
    for (let round = 0; round < 4; round++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }
  const matching = (url: string) =>
    backend.match((request) =>
      url.endsWith('?') ? request.urlWithParams.startsWith(url) : request.urlWithParams.split('?')[0] === url,
    );
  async function take(url: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= matching(url).filter((request) => !request.cancelled)[0];
      expect(found, url).toBeDefined();
    });
    return found as TestRequest;
  }
  const answer = async (url: string, body: object, status = 200) => {
    (await take(url)).flush(body, { status, statusText: 'x' });
    await settle();
  };
  const lose = async (url: string) => {
    (await take(url)).error(new ProgressEvent('error'));
    await settle();
  };
  /** Answers every read of the lists that is waiting. */
  const lists = async (data: Roster, entries: RosterWaitlistEntry[] = []) => {
    await settle();
    for (let round = 0; round < 3; round++) {
      for (const request of matching(ROSTER)) if (!request.cancelled) request.flush(data);
      for (const request of matching(WAITLIST)) if (!request.cancelled) request.flush(pageOf(entries));
      await settle();
    }
  };

  async function render(data?: Roster, entries: RosterWaitlistEntry[] = []) {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Notifier, useValue: notifier },
        { provide: BreakpointObserver, useValue: { observe: () => of({ matches: false }) } },
        {
          provide: StudioStore,
          useValue: { name: () => 'Fig Street Pottery', details: () => ({ phone: '(212) 555-0147' }) },
        },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const signedIn = TestBed.inject(AuthStore).refresh();
    await answer(ME, mira);
    await signedIn;
    const fixture = TestBed.createComponent(RosterPage);
    fixture.componentRef.setInput('id', 'k1');
    element = fixture.nativeElement;
    document.body.append(element);
    if (data) await lists(data, entries);
  }

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    document.body.replaceChildren();
  });

  const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
  const outcome = () => element.querySelector('app-outcome')?.textContent?.replace(/\s+/g, ' ').trim();
  const status = () => element.querySelector('.saved')?.textContent?.trim();
  const waitlist = () => element.querySelector('app-roster-waitlist') as HTMLElement;
  const radio = (name: string, value: 'ATTENDED' | 'NO_SHOW') =>
    element.querySelector(`[aria-label="Attendance for ${name}"] input[value="${value}"]`) as HTMLInputElement;

  describe('US-32 the waitlist', () => {
    it('lists who waits in order with contact details and the time joined (AC-32.1)', async () => {
      const second = waiting('w2', 2, 'Ben Okafor', {
        customer: { id: 'u2', name: 'Ben Okafor', email: 'b@example.com', phone: '555-0101' },
      });
      await render(roster([ana], { waitingCount: 2 }), [waiting('w1', 1, 'Ana Lee'), second]);
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waitlist (2)');
      const rows = [...waitlist().querySelectorAll('tbody tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()),
      );
      expect(rows.map((row) => row.slice(0, 2))).toEqual([
        ['1', 'Ana Lee'],
        ['2', 'Ben Okafor'],
      ]);
      expect(rows[1][3]).toBe('555-0101');
      expect(waitlist().querySelector('a[href="mailto:w1@example.com"]')).not.toBeNull();
      expect(rows[0][4]).toContain('10:00');
    });

    it('says in words that it is loading, then that nobody is waiting (AC-32.2)', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      expect(waitlist().textContent).toContain('Loading the waitlist…');
      await answer(WAITLIST, pageOf([]));
      expect(waitlist().textContent).toContain('Nobody is waiting');
    });

    it('reads every page of a long waitlist', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      await answer(WAITLIST, pageOf([waiting('w1', 1, 'One')], 0, 2));
      await answer(WAITLIST, pageOf([waiting('w2', 2, 'Two')], 1, 2));
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waitlist (2)');
    });

    it('says who was waiting when the class was cancelled (AC-32.4)', async () => {
      await render(roster([], { status: 'CANCELLED' }), [waiting('w1', 1, 'Ana Lee')]);
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waiting when the class was cancelled (1)');
      expect(waitlist().textContent).toContain('Ana Lee');
    });

    it('says that nobody was waiting on a cancelled class', async () => {
      await render(roster([], { status: 'CANCELLED' }));
      expect(waitlist().textContent).toContain('Nobody was waiting when the class was cancelled');
    });

    it('offers to load it again after a failure', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      await answer(WAITLIST, problem('internal-error', 500), 500);
      expect(waitlist().textContent).toContain('We couldn’t load the waitlist');
      waitlist().querySelector('button')?.click();
      await settle();
      await answer(WAITLIST, pageOf([]));
      expect(waitlist().textContent).toContain('Nobody is waiting');
    });
  });

  describe('rows that move, and people who change', () => {
    it('keeps the focus on a waitlist link whose row is moved', async () => {
      const first = waiting('w1', 1, 'Ana Lee');
      const second = waiting('w2', 2, 'Ben Okafor');
      const fixture = TestBed.createComponent(RosterWaitlist);
      const host = fixture.nativeElement as HTMLElement;
      document.body.append(host);
      const show = async (...entries: RosterWaitlistEntry[]) => {
        fixture.componentRef.setInput('entries', entries);
        await fixture.whenStable();
      };
      await show(first, second);
      for (const order of [
        [second, first],
        [first, second],
      ]) {
        const link = host.querySelector<HTMLAnchorElement>('a[href="mailto:w1@example.com"]');
        link?.focus();
        await show(...order);
        expect(document.activeElement).toBe(link);
      }
    });

    it('when another account signs in while a mark is on its way, is not sure and claims nothing', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      const request = await take(MARK);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      request.flush({ bookingId: 'b1', value: 'ATTENDED' });
      await settle();
      await lists(roster([ana], {}, true));
      expect(status()).toBe('');
      expect(outcome()).toContain('You’re now signed in as Jo Park.');
      expect(outcome()).toContain('We couldn’t confirm whether Ana Ruiz’s mark was saved.');
    });
  });

  describe('US-33 attendance', () => {
    it('before the start says when it opens, with no controls (SCR-13)', async () => {
      await render(roster([ana]));
      expect(text()).toContain('Attendance opens at the start and stays open until Sat 23 Jan, 10:00 AM EST.');
      expect(element.querySelector('tbody')?.textContent?.replace(/\s+/g, ' ')).toContain('Opens at 10:00 AM EST');
      expect(element.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    });

    it('in the window says who may change it, and saves a mark on the press (AC-33.1)', async () => {
      await render(roster([ana, ben], {}, true));
      expect(text()).toContain(
        'Attendance is open until Sat 23 Jan, 10:00 AM EST. Until then, teachers and admins can change a mark.',
      );
      expect(status()).toBe('');
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
      expect(text()).toContain('Saving…');
      await answer(ME, mira);
      const sent = await take(MARK);
      expect(sent.request.method).toBe('PUT');
      expect(sent.request.body).toEqual({ value: 'ATTENDED' });
      sent.flush({ bookingId: 'b1', value: 'ATTENDED' });
      await settle();
      expect(status()).toBe('Ana Ruiz marked Attended.');
      expect(text()).not.toContain('Saving…');
    });

    it('takes no second press on a booking while its mark is on its way', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      radio('Ana Ruiz', 'NO_SHOW').click();
      await settle();
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
      expect(radio('Ana Ruiz', 'NO_SHOW').checked).toBe(false);
      await answer(ME, mira);
      await answer(MARK, {});
      expect(backend.match(MARK)).toHaveLength(0);
    });

    it('changes a mark (AC-33.2) and sends nothing for the mark already shown', async () => {
      await render(roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      radio('Ana Ruiz', 'NO_SHOW').click();
      await settle();
      backend.expectNone(ME);
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK, {});
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
    });

    it('after the window shows the marks read-only and says when it ended (AC-33.5)', async () => {
      await render(roster([{ ...ana, attendance: 'ATTENDED' }, ben], { started: true }));
      expect(text()).toContain('The 7-day window to change attendance ended on Sat 23 Jan, 10:00 AM EST.');
      expect(element.querySelectorAll('input[type="radio"]')).toHaveLength(0);
      const chips = [...element.querySelectorAll('tbody app-status-chip')].map((chip) => chip.textContent?.trim());
      expect(chips.join()).toContain('Attended');
      expect(chips.join()).toContain('Not marked');
    });

    it('says that nobody was booked on a started class (AC-33.7)', async () => {
      await render(roster([], {}, true));
      expect(text()).toContain('Nobody was booked on this class');
      expect(text()).not.toContain('Book for a customer No one');
    });

    async function press(data = roster([ana], {}, true)) {
      await render(data);
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
    }

    it.each([
      [
        problem('attendance-window-not-open', 422, { markableFrom: '2027-01-16T15:00:00Z' }),
        'You can mark attendance from 10:00 AM EST',
      ],
      [
        problem('attendance-window-closed', 422, { markableUntil: '2027-01-23T15:00:00Z' }),
        'The 7-day window to change attendance ended on Sat 23 Jan 2027, 10:00 AM EST.',
      ],
      [problem('booking-not-confirmed', 422), 'Ana Ruiz’s booking has been cancelled, so there is nothing to mark.'],
      [problem('busy', 503), 'The booking system is busy. Ana Ruiz is still marked Not marked.'],
      [problem('bad-request', 400), 'Ana Ruiz is still marked Not marked. Try again.'],
    ])('words a refused mark: %o (AC-33.3, AC-33.5)', async (body, said) => {
      await press();
      await answer(MARK, body, body.status);
      expect(outcome()).toContain(said);
      expect(radio('Ana Ruiz', 'ATTENDED')?.checked).not.toBe(true);
    });

    it('reads a lost answer back, and claims only what it shows', async () => {
      await press();
      await lose(MARK);
      await answer(ROSTER, roster([{ ...ana, attendance: 'ATTENDED' }], {}, true));
      expect(status()).toBe('Ana Ruiz marked Attended. No answer came back at first, so we checked.');
      expect(outcome()).toBeUndefined();
    });

    it('is not sure after a lost answer, on the next press too, and may send the shown mark again', async () => {
      await press(roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      await lose(MARK);
      await answer(ROSTER, roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      expect(outcome()).toContain('We’re not sure yet');
      expect(outcome()).toContain('Ana Ruiz still shows as No-show.');
      // The shown mark again: the unanswered one may still land, so it is sent.
      radio('Ana Ruiz', 'NO_SHOW').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK, problem('busy', 503), 503);
      expect(outcome()).toContain('We’re not sure yet');
      expect(outcome()).not.toContain('The booking system is busy. Ana Ruiz is still marked');
    });

    it('says when a lost answer can’t be checked', async () => {
      await press();
      await lose(MARK);
      await answer(ROSTER, problem('internal-error', 500), 500);
      expect(outcome()).toContain('We couldn’t confirm whether Ana Ruiz’s mark was saved.');
    });

    it('sends nothing when another member of staff has signed in meanwhile', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, jo);
      backend.expectNone(MARK);
      expect(outcome()).toContain('You’re now signed in as Jo Park.');
      expect(outcome()).toContain('Nothing was changed.');
    });
  });

  describe('US-24 booking for a customer (SCR-14)', () => {
    const dialog = () => document.querySelector('mat-dialog-container') as HTMLElement;
    const said = () => dialog()?.textContent?.replace(/\s+/g, ' ') ?? '';
    const primary = () => dialog().querySelector<HTMLButtonElement>('button.primary');
    const match = { id: 'u9', name: 'Cara Diaz', email: 'cara@example.com' };
    const full = { capacity: 1 };

    async function open(data = roster([ana]), entries: RosterWaitlistEntry[] = []) {
      await render(data, entries);
      element.querySelector<HTMLButtonElement>('button.book')?.click();
      await lists(data, entries);
      // The guard against a double click on what opened it.
      await vi.waitFor(() => expect(dialog().querySelector('app-book-for-customer-dialog.opening')).toBeNull(), {
        timeout: 2000,
      });
    }
    async function type(value: string) {
      const input = dialog().querySelector('#customer-search') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      await settle();
    }
    async function choose(found = [match], query = 'car') {
      await type(query);
      await answer(SEARCH, { content: found });
      dialog().querySelector<HTMLInputElement>('input[type="radio"]')?.click();
      await settle();
    }
    async function press(data = roster([ana]), entries: RosterWaitlistEntry[] = []) {
      primary()?.click();
      await settle();
      await answer(ME, mira);
      await answer(ROSTER, data);
      await answer(WAITLIST, pageOf(entries));
    }

    it('asks for 3 characters before it searches (AC-24.3)', async () => {
      await open();
      await type('ru');
      await new Promise((resolve) => setTimeout(resolve, 350));
      await settle();
      backend.expectNone((request) => request.url.startsWith(SEARCH));
      expect(said()).toContain('Type at least 3 letters');
      expect(dialog().querySelectorAll('input[type="radio"]')).toHaveLength(0);
    });

    it('says that it is searching, then how many were found, by name and email', async () => {
      await open();
      await type('car');
      expect(said()).toContain('Searching…');
      const request = await take(SEARCH);
      expect(request.request.urlWithParams).toContain('q=car');
      request.flush({ content: [match, { ...match, id: 'u8', email: 'cara2@example.com' }] });
      await settle();
      expect(said()).toContain('2 customers found');
      expect(said()).toContain('cara2@example.com');
      expect(primary()).toBeNull();
    });

    it('says when the results stop at ten', async () => {
      await open();
      await type('car');
      await answer(SEARCH, { content: Array.from({ length: 10 }, (_, i) => ({ ...match, id: `u${i}` })) });
      expect(said()).toContain('10 customers found. Only the first 10 are shown: type more to narrow it.');
    });

    it('says when nobody matches, and offers no account (AC-24.5)', async () => {
      await open();
      await type('zed');
      await answer(SEARCH, { content: [] });
      expect(said()).toContain('No customer found. Customers need to sign up themselves.');
      expect([...dialog().querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Cancel']);
    });

    it('offers to search again after a failure', async () => {
      await open();
      await type('car');
      await answer(SEARCH, problem('internal-error', 500), 500);
      expect(said()).toContain('We couldn’t search. Try again.');
      [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Try again')?.click();
      await settle();
      await answer(SEARCH, { content: [match] });
      expect(said()).toContain('1 customer found');
    });

    it('books a seat: reads the class again, sends the customer’s id, then says it (AC-24.1)', async () => {
      await open();
      await choose();
      expect(said()).toContain('5 seats left.');
      expect(primary()?.textContent?.trim()).toBe('Book Cara Diaz');
      await press();
      const sent = await take(BOOK);
      expect(sent.request.body).toEqual({ customerId: 'u9' });
      expect(sent.request.method).toBe('POST');
      sent.flush({ id: 'b9' }, { status: 201, statusText: 'x' });
      await settle();
      await lists(roster([ana, booking('b9', 'Cara Diaz')]));
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await settle();
      expect(status()).toBe('Cara Diaz is booked. They were emailed.');
      // The lists are read again once it is said.
      await lists(roster([ana, booking('b9', 'Cara Diaz')]));
      expect(document.activeElement).toBe(element.querySelector('button.book'));
      expect(text()).toContain('Booked (2)');
    });

    it('adds to the waitlist of a full class, and says the place (AC-24.2)', async () => {
      await open(roster([ana], full));
      await choose();
      expect(said()).toContain('Full. Waitlist closing time: Sat 16 Jan, 8:00 AM EST.');
      expect(primary()?.textContent?.trim()).toBe('Add Cara Diaz to the waitlist');
      await press(roster([ana], full));
      await answer(JOIN, { entryId: 'w9', position: 3 }, 201);
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await lists(roster([ana], full));
      expect(status()).toBe('Cara Diaz is number 3 on the waitlist.');
    });

    it('says when the chosen customer is already booked, with no button (AC-24.4)', async () => {
      await open();
      await choose([{ id: 'c-b1', name: 'Ana Ruiz', email: 'b1@example.com' }], 'ana');
      expect(said()).toContain('Ana Ruiz is already booked for this class');
      expect(primary()).toBeNull();
    });

    it('says when the chosen customer already waits for a full class', async () => {
      await open(roster([ana], full), [waiting('w1', 2, 'Cara Diaz', { customer: { ...match, phone: null } })]);
      await choose();
      expect(said()).toContain('Cara Diaz is number 2 on the waitlist for this class.');
      expect(primary()).toBeNull();
    });

    it('asks again when the class has just filled up, with the safe answer prominent', async () => {
      await open();
      await choose();
      await press(roster([ana], full));
      backend.expectNone(BOOK);
      backend.expectNone(JOIN);
      expect(said()).toContain('This class has just filled up. Add Cara to the waitlist instead?');
      expect(primary()?.textContent?.trim()).toBe('Add Cara Diaz to the waitlist');
      expect(primary()?.className).toContain('outlined');
      expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
      // A double click answers nothing.
      primary()?.click();
      await settle();
      backend.expectNone(ME);
    });

    it.each([
      [problem('already-booked', 409), 'Cara Diaz is already booked for this class'],
      [problem('already-waiting', 409), 'Cara Diaz is already on the waitlist for this class'],
      [problem('busy', 503), 'The booking system is busy. Try again in a moment. Cara Diaz was not booked.'],
      [problem('class-started', 422), 'Pinch pots has started, so nobody can be booked or added to the waitlist.'],
      [
        problem('class-cancelled', 422),
        'Pinch pots has been cancelled, so nobody can be booked or added to the waitlist.',
      ],
      [problem('customer-not-active', 422), 'Cara Diaz can’t be booked: their account isn’t active.'],
      [problem('not-found', 404), 'We can’t find this class any more.'],
    ])('words the server’s answer %o', async (body, words) => {
      await open();
      await choose();
      await press();
      await answer(BOOK, body, body.status);
      await lists(roster([ana]));
      expect(said()).toContain(words);
    });

    it('offers the waitlist after the server says the class is full, or says that it has closed', async () => {
      await open();
      await choose();
      await press();
      await answer(BOOK, problem('class-full', 409, { waitlistOpen: true }), 409);
      await lists(roster([ana], full));
      expect(said()).toContain('This class has just filled up. Add Cara to the waitlist instead?');
      await vi.waitFor(() => expect(dialog().querySelector('app-book-for-customer-dialog.opening')).toBeNull(), {
        timeout: 2000,
      });
      await press(roster([ana], full));
      await answer(JOIN, problem('waitlist-closed', 422), 422);
      await lists(roster([ana], full));
      expect(said()).toContain('The waitlist for this class has closed.');
      expect(said()).toContain('Full. The waitlist has closed.');
      expect(primary()).toBeNull();
    });

    it('offers the seat when one has come free', async () => {
      await open(roster([ana], full));
      await choose();
      await press(roster([ana], full));
      await answer(JOIN, problem('seats-available', 409), 409);
      await lists(roster([], full));
      expect(said()).toContain('A seat has come free. Book Cara instead?');
      expect(primary()?.textContent?.trim()).toBe('Book Cara Diaz');
    });

    it('after a lost answer says it isn’t sure, checks before sending again, and claims its own booking', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await lists(roster([ana]));
      expect(said()).toContain('We’re not sure yet');
      expect(said()).toContain('Cara Diaz doesn’t show as booked.');
      expect(said()).not.toContain('was not booked');
      const landed = booking('b9', 'Cara Diaz', {
        customer: { ...match, phone: null },
        source: 'STAFF',
      });
      await press(roster([ana, landed]));
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await lists(roster([ana, landed]));
      backend.expectNone(BOOK);
      expect(status()).toBe('Cara Diaz is booked. They were emailed. No answer came back at first, so we checked.');
    });

    it('does not claim a booking the customer made themselves (PD-38)', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await lists(roster([ana]));
      await press(roster([ana, booking('b9', 'Cara Diaz', { customer: { ...match, phone: null } })]));
      expect(said()).toContain('Cara Diaz is already booked for this class');
    });

    it('stays unsure when the try after a lost answer is refused', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await lists(roster([ana]));
      await press();
      await answer(BOOK, problem('busy', 503), 503);
      expect(said()).toContain('We couldn’t confirm whether Cara Diaz was booked.');
      expect(said()).not.toContain('was not booked');
    });

    it('drops "Try again" with its button once the lists show the booking after all', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await lists(roster([ana]));
      expect(said()).toContain('Try again');
      // Another tab's change has the page read again, and it has landed.
      const landed = booking('b9', 'Cara Diaz', { customer: { ...match, phone: null }, source: 'STAFF' });
      TestBed.inject(MatDialog).openDialogs[0].componentInstance.data.stale();
      await lists(roster([ana, landed]));
      expect(said()).not.toContain('Try again');
      expect(said()).toContain('Cara Diaz is already booked for this class');
      expect(primary()).toBeNull();
    });

    it('does not name "Try again" where a refusal after a lost answer leaves no button', async () => {
      await open(roster([ana], full));
      await choose();
      await press(roster([ana], full));
      await lose(JOIN);
      await lists(roster([ana], full));
      await press(roster([ana], full));
      await answer(JOIN, problem('waitlist-closed', 422), 422);
      await lists(roster([ana], full));
      expect(said()).toContain('We’re not sure whether an earlier try for Cara Diaz got through.');
      expect(said()).not.toContain('Try again');
      expect(primary()).toBeNull();
    });

    it.each([
      [
        'Cara’s own place',
        'STAFF',
        'Cara Diaz is number 1 on the waitlist. No answer came back at first, so we checked.',
      ],
      ['one she made herself', 'SELF', ''],
    ] as const)('after a lost answer to adding, claims only staff’s entry: %s', async (_name, source, claimed) => {
      await open(roster([ana], full));
      await choose();
      await press(roster([ana], full));
      await lose(JOIN);
      await lists(roster([ana], full), [
        waiting('w9', 1, 'Cara Diaz', { customer: { ...match, phone: null }, source }),
      ]);
      if (claimed) {
        await vi.waitFor(() => expect(dialog()).toBeNull());
        await settle();
        expect(status()).toBe(claimed);
      } else {
        expect(status()).toBe('');
        expect(said()).toContain('Cara Diaz is already on the waitlist for this class');
      }
    });

    it('asks again when the class was renamed since it was shown, and sends nothing', async () => {
      await open();
      await choose();
      await press(roster([ana], { title: 'Raku' }));
      backend.expectNone(BOOK);
      expect(said()).toContain('This class has changed. Nothing was sent.');
    });

    it('when another account signs in while the booking is on its way, is not sure', async () => {
      await open();
      await choose();
      await press();
      const request = await take(BOOK);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      request.flush({ id: 'b9' }, { status: 201, statusText: 'x' });
      await settle();
      await lists(roster([ana]));
      expect(outcome()).toContain('We’re not sure whether Cara Diaz was booked or added.');
      expect(status()).toBe('');
    });

    it('sends nothing for a dialog closed while the class was read', async () => {
      await open();
      await choose();
      primary()?.click();
      await settle();
      await answer(ME, mira);
      TestBed.inject(MatDialog).closeAll();
      await settle();
      await answer(ROSTER, roster([ana]));
      await answer(WAITLIST, pageOf([]));
      backend.expectNone(BOOK);
      expect(notifier.error).toHaveBeenCalledWith(
        'You closed the question, so nothing was sent. Cara Diaz was not booked.',
      );
    });

    it('closes for another member of staff, drops what was typed and sends nothing', async () => {
      await open();
      await choose();
      primary()?.click();
      await settle();
      await answer(ME, jo);
      backend.expectNone(BOOK);
      await vi.waitFor(() => expect(dialog()).toBeNull());
      expect(outcome()).toContain('You’re now signed in as Jo Park. Nothing was booked.');
      expect(outcome()).not.toContain('Cara');
    });

    it('keeps no customer’s name in the address, the title or storage', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await lists(roster([ana]));
      const kept = `${location.href} ${document.title} ${JSON.stringify(localStorage)} ${JSON.stringify(sessionStorage)}`;
      expect(kept).not.toContain('Cara');
      expect(kept).not.toContain('car');
      expect(TestBed.inject(LostAnswers).has('s1', 'staff-book k1 u9')).toBe(true);
    });

    it('is closed once the class has started, with the reason', async () => {
      await render(roster([ana], {}, true));
      const button = [...element.querySelectorAll('button')].find(
        (each) => each.textContent?.trim() === 'Book for a customer',
      ) as HTMLButtonElement;
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      await settle();
      expect(dialog()).toBeNull();
      expect(text()).toContain('it can’t be edited, cancelled or booked into');
    });

    it('is offered where nobody has booked yet', async () => {
      await render(roster([]));
      const buttons = [...element.querySelectorAll('button')].filter(
        (each) => each.textContent?.trim() === 'Book for a customer',
      );
      expect(buttons).toHaveLength(2);
    });
  });
});
