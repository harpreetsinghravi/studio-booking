import { LiveAnnouncer } from '@angular/cdk/a11y';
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
  let compact = false;
  let page: { destroy(): void };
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
        { provide: BreakpointObserver, useValue: { observe: () => of({ matches: compact }) } },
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
    page = fixture;
    fixture.componentRef.setInput('id', 'k1');
    element = fixture.nativeElement;
    document.body.append(element);
    if (data) await lists(data, entries);
  }

  afterEach(async () => {
    compact = false;
    vi.restoreAllMocks();
    TestBed.inject(MatDialog).closeAll();
    document.body.replaceChildren();
  });

  const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
  const outcome = () => element.querySelector('app-outcome')?.textContent?.replace(/\s+/g, ' ').trim();
  /** The two lines above the lists: the booking made (shown, and announced) and the mark saved (said only). */
  const status = () =>
    [...element.querySelectorAll('.saved, .mark-saved')].map((line) => line.textContent?.trim()).join('');
  /** What is said with one person, under their buttons. */
  const note = (id = 'b1') =>
    element.querySelector(`[data-booking="${id}"] .mark-note`)?.textContent?.replace(/\s+/g, ' ').trim();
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
      // The button has gone: the section's heading has the focus, not the top of the page (D11).
      expect(document.activeElement).toBe(waitlist().querySelector('h2'));
    });

    it('starts again when the list changed between two pages (m6)', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      const page = (content: RosterWaitlistEntry[], number: number, total: number) => ({
        content,
        page: { number, size: 100, totalElements: total, totalPages: 2 },
      });
      await answer(WAITLIST, page([waiting('w1', 1, 'One')], 0, 3));
      // Somebody left between the two reads.
      await answer(WAITLIST, page([waiting('w3', 2, 'Three')], 1, 2));
      await answer(WAITLIST, page([waiting('w2', 1, 'Two')], 0, 2));
      await answer(WAITLIST, page([waiting('w3', 2, 'Three')], 1, 2));
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waitlist (2)');
      expect(waitlist().textContent).toContain('Two');
    });

    it('starts again a few times at most, then shows what it has', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      for (let tried = 0; tried < 3; tried++) {
        await answer(WAITLIST, pageOf([waiting('w1', 1, 'One')], 0, 2));
        await answer(WAITLIST, pageOf([waiting('w3', 3, 'Three')], 1, 2));
      }
      backend.expectNone((request) => request.urlWithParams.startsWith(WAITLIST));
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waitlist (2)');
    });

    const again = async (data: Roster) => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await answer(ME, mira);
      await answer(ROSTER, data);
    };

    it('starts again when 101 fall to 100 between the two pages, and the last is not lost (m6)', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      const people = (from: number, count: number) =>
        Array.from({ length: count }, (_, i) => waiting(`w${from + i}`, i + 1, `Guest ${from + i}`));
      const page = (content: RosterWaitlistEntry[], number: number, total: number) => ({
        content,
        page: { number, size: 100, totalElements: total, totalPages: Math.ceil(total / 100) },
      });
      await answer(WAITLIST, page(people(1, 100), 0, 101));
      await answer(WAITLIST, page([], 1, 100));
      await answer(WAITLIST, page(people(2, 100), 0, 100));
      expect(waitlist().querySelector('h2')?.textContent).toBe('Waitlist (100)');
      expect(waitlist().textContent).toContain('Guest 101');
    });

    it('is read again when the class’s numbers change (m7)', async () => {
      await render(roster([ana]));
      await again(roster([ana], { waitingCount: 1 }));
      await answer(WAITLIST, pageOf([waiting('w1', 1, 'Ana Lee')]));
      expect(waitlist().textContent).toContain('Ana Lee');
    });

    it('drops the previous person’s list when another signs in (m7)', async () => {
      await render(roster([ana], { waitingCount: 1 }), [waiting('w1', 1, 'Ana Lee')]);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      expect(waitlist().textContent).not.toContain('Ana Lee');
      expect(waitlist().textContent).toContain('Loading the waitlist…');
    });
  });

  describe('the class starting while the page is open (m5)', () => {
    const later = (bookings = [ana]) => roster(bookings);
    const openNow = (bookings = [ana]) => roster(bookings, {}, true);
    const radios = () => element.querySelectorAll('input[type="radio"]').length;
    /** The page is looked at: by the clock (fake), or by the tab coming back. */
    const tick = async (ms = 30_000) => {
      await vi.advanceTimersByTimeAsync(ms);
      await settle();
    };
    const seen = async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
    };
    const at = (time: string) => vi.setSystemTime(new Date(time));

    beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] }));
    afterEach(() => vi.useRealTimers());

    it('asks nothing before this device thinks it is time', async () => {
      at('2027-01-16T14:00:00Z');
      await render(later());
      await tick();
      backend.expectNone(ME);
      backend.expectNone(ROSTER);
    });

    it('asks who is signed in, then for the roster, every 30 seconds and no sooner, until the server says it has started', async () => {
      at('2027-01-16T16:00:00Z');
      await render(later());
      backend.expectNone(ME);
      await tick();
      backend.expectNone(ROSTER);
      await answer(ME, mira);
      await answer(ROSTER, later());
      // A fast clock: the server says it hasn't started. Nothing more until the next tick.
      backend.expectNone(ME);
      await tick(29_000);
      backend.expectNone(ME);
      await tick(1_000);
      await answer(ME, mira);
      await answer(ROSTER, openNow());
      expect(radios()).toBe(2);
      // Started: nothing is left to notice, and no timer asks on.
      await tick();
      backend.expectNone(ME);
      backend.expectNone(ROSTER);
    });

    it('asks when the tab is seen again, whatever this device’s clock says, and a failed read changes nothing', async () => {
      at('2027-01-10T00:00:00Z');
      await render(later());
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      backend.expectNone(ME);
      visibility.mockRestore();
      await seen();
      await answer(ME, mira);
      await lose(ROSTER);
      expect(text()).toContain('Ana Ruiz');
      await seen();
      await answer(ME, mira);
      await answer(ROSTER, openNow());
      expect(radios()).toBe(2);
    });

    it('reads a started class again when the tab is seen, to show colleagues’ marks (Q5)', async () => {
      await render(openNow());
      await seen();
      await answer(ME, mira);
      await answer(ROSTER, openNow([{ ...ana, attendance: 'ATTENDED' }]));
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
    });

    it('reads nothing of a class whose marks are settled', async () => {
      await render(roster([ana], { started: true }));
      await seen();
      backend.expectNone(ME);
    });

    it('keeps a mark saved while such a read was on its way', async () => {
      await render(openNow());
      await seen();
      await answer(ME, mira);
      const old = await take(ROSTER);
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK, {});
      old.flush(openNow());
      await settle();
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
    });

    it.each(['edit', 'cancel', 'book'])(
      'keeps the focus on the %s action when the class starts (Q1)',
      async (action) => {
        await render(later());
        const control = element.querySelector<HTMLElement>(`[data-action="${action}"]`) as HTMLElement;
        control.focus();
        await arrive(openNow());
        expect(element.querySelector(`[data-action="${action}"]`)).toBe(control);
        expect(document.activeElement).toBe(control);
        expect(control.getAttribute('aria-disabled')).toBe('true');
        control.click();
        await settle();
        expect(document.querySelector('mat-dialog-container')).toBeNull();
      },
    );

    it('follows the action below the lists on a narrow screen', async () => {
      compact = true;
      await render(later());
      (element.querySelector('app-page-header [data-action="book"]') as HTMLElement).focus();
      await arrive(openNow());
      expect(document.activeElement).toBe(element.querySelector('.closed-actions [data-action="book"]'));
    });

    it('asks for no roster where the session has ended, and goes to one page only', async () => {
      await render(later());
      await seen();
      await answer(ME, problem('unauthenticated', 401), 401);
      backend.expectNone(ROSTER);
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledExactlyOnceWith(['/signed-out'], expect.anything());
    });

    it.each([
      ['before the roster is asked for', false],
      ['while the roster is on its way', true],
    ])('takes over nothing when another account has signed in %s', async (_when, during) => {
      await render(later());
      await seen();
      if (during) {
        await answer(ME, mira);
        const request = await take(ROSTER);
        const read = TestBed.inject(AuthStore).refresh();
        await answer(ME, jo);
        await read;
        for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
        request.flush(openNow());
        await settle();
      } else {
        await answer(ME, jo);
        for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
        backend.expectNone(ROSTER);
      }
      expect(radios()).toBe(0);
    });

    it('does not cancel a read that is on its way, e.g. the one after a booking (N5)', async () => {
      await render(later());
      await seen();
      await answer(ME, mira);
      const old = await take(ROSTER);
      // Opening the dialog has the class read again; nothing on the page has changed yet.
      element.querySelector<HTMLButtonElement>('button.book')?.click();
      await settle();
      const newer = matching(ROSTER).find((request) => request !== old) as TestRequest;
      old.flush(openNow());
      await settle();
      expect(newer.cancelled).toBe(false);
      expect(radios()).toBe(0);
      await lists(later([ana, ben]));
    });

    it('stops looking once the page is left (N5)', async () => {
      await render(later());
      const timers = vi.getTimerCount();
      page.destroy();
      expect(vi.getTimerCount()).toBe(timers - 1);
    });

    it('does not take over a read that was asked before the page changed', async () => {
      await render(later());
      await seen();
      await answer(ME, mira);
      const old = await take(ROSTER);
      element.querySelector<HTMLButtonElement>('button.book')?.click();
      await lists(later([ana, ben]));
      old.flush(openNow());
      await settle();
      expect(radios()).toBe(0);
      expect(text()).toContain('Booked (2)');
    });

    /** The focus is where it is when the roster arrives. */
    async function arrive(data: Roster) {
      await seen();
      await answer(ME, mira);
      await answer(ROSTER, data);
    }

    it('moves no focus where nothing on the page had it (N1)', async () => {
      await render(later());
      const heading = element.querySelector('h1') as HTMLElement;
      const focus = vi.spyOn(heading, 'focus');
      await arrive(openNow());
      expect(focus).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(document.body);
    });

    it('leaves the focus on a control that stays', async () => {
      await render(later());
      const link = element.querySelector<HTMLAnchorElement>('a[href="mailto:b1@example.com"]') as HTMLAnchorElement;
      link.focus();
      const focus = vi.spyOn(element.querySelector('h1') as HTMLElement, 'focus');
      await arrive(openNow());
      expect(document.activeElement).toBe(link);
      expect(focus).not.toHaveBeenCalled();
    });

    it('where the focused button has gone, gives the focus to that person, without scrolling', async () => {
      await render(later());
      const button = element.querySelector<HTMLButtonElement>('button.cancel-button') as HTMLButtonElement;
      button.focus();
      await arrive(openNow());
      expect(button.isConnected).toBe(false);
      expect(document.activeElement?.textContent).toBe('Ana Ruiz');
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

  describe('US-23 cancelling after another account has signed in (2c)', () => {
    it('reads the roster again, as the message points to it', async () => {
      await render(roster([ana]));
      element.querySelector<HTMLButtonElement>('button.cancel-button')?.click();
      await settle();
      await new Promise((resolve) => setTimeout(resolve, 700));
      [...document.querySelectorAll<HTMLButtonElement>('mat-dialog-container button')]
        .find((button) => button.textContent?.trim() === 'Cancel booking')
        ?.click();
      await settle();
      await answer(ME, mira);
      await answer(ROSTER, roster([ana]));
      const request = await take('/api/v1/staff/bookings/b1/cancel');
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
      request.flush({ id: 'b1' });
      await settle();
      await answer(ROSTER, roster([]));
      expect(text()).toContain('Booked (0)');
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

    const click = (value: 'ATTENDED' | 'NO_SHOW') => radio('Ana Ruiz', value).click();
    const checked = () =>
      [...element.querySelectorAll<HTMLInputElement>('[aria-label="Attendance for Ana Ruiz"] input')]
        .filter((input) => input.checked)
        .map((input) => input.value);
    /** Attended is on its way, No-show is pressed meanwhile. */
    async function chooseTwice(data = roster([ana], {}, true)) {
      await render(data);
      click('ATTENDED');
      await settle();
      click('NO_SHOW');
      await settle();
      await answer(ME, mira);
    }

    it('sends the last other choice once the first is saved, one request at a time (Q4)', async () => {
      await chooseTwice();
      expect(checked()).toEqual(['NO_SHOW']);
      const first = await take(MARK);
      expect(first.request.body).toEqual({ value: 'ATTENDED' });
      expect(matching(MARK)).toHaveLength(0);
      first.flush({});
      await settle();
      // Only the last choice is said: the first is not what the buttons show.
      expect(status()).toBe('');
      expect(checked()).toEqual(['NO_SHOW']);
      await answer(ME, mira);
      const second = await take(MARK);
      expect(second.request.body).toEqual({ value: 'NO_SHOW' });
      second.flush({});
      await settle();
      expect(status()).toBe('Ana Ruiz marked No-show.');
      expect(checked()).toEqual(['NO_SHOW']);
    });

    it('sends nothing more where the person went back to the first choice', async () => {
      await chooseTwice();
      click('ATTENDED');
      await settle();
      await answer(MARK, {});
      backend.expectNone(ME);
      expect(status()).toBe('Ana Ruiz marked Attended.');
      expect(checked()).toEqual(['ATTENDED']);
    });

    it('checks who is signed in again before the second choice', async () => {
      await chooseTwice();
      await answer(MARK, {});
      await answer(ME, jo);
      backend.expectNone(MARK);
      expect(outcome()).toContain('Ana Ruiz was marked Attended.');
      expect(outcome()).toContain('We didn’t send No-show for Ana Ruiz.');
      expect(outcome()).not.toContain('Nothing was changed.');
    });

    it.each([
      ['refused', problem('busy', 503), 'Ana Ruiz is still marked Not marked.'],
      ['refused as too early', problem('attendance-window-not-open', 422), 'You can’t mark attendance yet.'],
    ])('does not send it where the first is %s, and says so', async (_case, body, said) => {
      await chooseTwice();
      await answer(MARK, body, body.status);
      backend.expectNone(MARK);
      backend.expectNone(ME);
      expect(note()).toContain(said);
      expect(note()).toContain('We didn’t send your next choice, No-show.');
      const words = note() ?? '';
      expect(words.indexOf('We didn’t send')).toBeLessThan(words.indexOf(said));
      expect(checked()).toEqual([]);
    });

    it('does not send it where the first ended in doubt', async () => {
      await chooseTwice();
      await lose(MARK);
      await answer(ROSTER, roster([ana], {}, true));
      backend.expectNone(MARK);
      expect(note()).toContain('We’re not sure yet');
      expect(note()).toContain('We didn’t send your next choice, No-show.');
      expect(checked()).toEqual([]);
    });

    it('says above the list that it was not sent, where another account has taken over', async () => {
      await chooseTwice();
      const request = await take(MARK);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
      request.flush({});
      await settle();
      backend.expectNone(MARK);
      expect(outcome()).toContain('We didn’t send No-show for Ana Ruiz.');
      await lists(roster([ana], {}, true));
    });

    it('changes a mark (AC-33.2), and sends the shown mark again when it is pressed: the screen may be stale (Q5)', async () => {
      await render(roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      click('NO_SHOW');
      await settle();
      await answer(ME, mira);
      const again = await take(MARK);
      expect(again.request.body).toEqual({ value: 'NO_SHOW' });
      again.flush({});
      await settle();
      expect(status()).toBe('Ana Ruiz marked No-show.');
      click('ATTENDED');
      await settle();
      await answer(ME, mira);
      await answer(MARK, {});
      expect(checked()).toEqual(['ATTENDED']);
    });

    it('takes Space on the shown mark, but no double click and no arrow that comes back to it', async () => {
      await render(roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      const shown = radio('Ana Ruiz', 'NO_SHOW');
      const second = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 });
      shown.closest('label')?.dispatchEvent(second);
      expect(second.defaultPrevented).toBe(true);
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      shown.click();
      await settle();
      backend.expectNone(ME);
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, repeat: true }));
      await settle();
      backend.expectNone(ME);
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      await settle();
      await answer(ME, mira);
      await answer(MARK, {});
      expect(status()).toBe('Ana Ruiz marked No-show.');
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
      // The end of the window holds for the page; everything else is said with the person.
      const atTop = body.type === 'x/attendance-window-closed';
      expect(atTop ? outcome() : note()).toContain(said);
      expect(atTop ? note() : outcome()).toBeUndefined();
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
      expect(note()).toContain('We’re not sure yet');
      expect(note()).toContain('Ana Ruiz still shows as No-show.');
      // The shown mark again: the unanswered one may still land, so it is sent.
      radio('Ana Ruiz', 'NO_SHOW').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK, problem('busy', 503), 503);
      expect(note()).toContain('We’re not sure yet');
      expect(note()).not.toContain('The booking system is busy. Ana Ruiz is still marked');
    });

    it('says when a lost answer can’t be checked', async () => {
      await press();
      await lose(MARK);
      await answer(ROSTER, problem('internal-error', 500), 500);
      expect(note()).toContain('We couldn’t confirm whether Ana Ruiz’s mark was saved.');
    });

    const MARK_BEN = '/api/v1/staff/bookings/b2/attendance';
    /** Both pressed before either is answered. */
    async function pressBoth() {
      await render(roster([ana, ben], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      radio('Ben Cole', 'ATTENDED').click();
      await settle();
      for (const request of matching(ME)) request.flush(mira);
      await settle();
    }

    it('says each person’s failure with them: neither erases the other (M2, D1)', async () => {
      await pressBoth();
      await answer(MARK, problem('busy', 503), 503);
      await answer(MARK_BEN, problem('busy', 503), 503);
      expect(note('b1')).toContain('Ana Ruiz is still marked Not marked.');
      expect(note('b2')).toContain('Ben Cole is still marked Not marked.');
      expect(outcome()).toBeUndefined();
      // Each in a live region of its own that was there before, so one does not replace the other.
      expect(element.querySelectorAll('[data-booking] [role="status"] .mark-note')).toHaveLength(2);
      // Pressing one again takes only that one away.
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      expect(note('b1')).toBeUndefined();
      expect(note('b2')).toContain('Ben Cole');
      await answer(ME, mira);
      await answer(MARK, {});
      expect(note('b2')).toContain('Ben Cole');
    });

    it('says both lost answers, and leaves the focus where it is', async () => {
      await pressBoth();
      radio('Ben Cole', 'ATTENDED').focus();
      await lose(MARK);
      await lose(MARK_BEN);
      for (const request of matching(ROSTER)) request.flush(roster([ana, ben], {}, true));
      await settle();
      expect(note('b1')).toContain('We’re not sure yet');
      expect(note('b2')).toContain('We’re not sure yet');
      expect(document.activeElement).toBe(radio('Ben Cole', 'ATTENDED'));
    });

    it('takes from a read-back only the booking it checked: a mark saved since stays (m1)', async () => {
      await pressBoth();
      await lose(MARK_BEN);
      const stale = await take(ROSTER);
      await answer(MARK, {});
      stale.flush(roster([ana, { ...ben, attendance: 'ATTENDED' }], {}, true));
      await settle();
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
      expect(radio('Ben Cole', 'ATTENDED').checked).toBe(true);
    });

    it('says the mark the read-back shows, also a colleague’s (m2)', async () => {
      await press();
      await lose(MARK);
      await answer(ROSTER, roster([{ ...ana, attendance: 'NO_SHOW' }], {}, true));
      expect(radio('Ana Ruiz', 'NO_SHOW').checked).toBe(true);
      expect(note()).toContain('Ana Ruiz still shows as No-show.');
    });

    it('says that a booking missing from the read-back is gone, above the lists (m2)', async () => {
      await press(roster([ana, ben], {}, true));
      await lose(MARK);
      await answer(ROSTER, roster([ben], {}, true));
      await lists(roster([ben], {}, true));
      expect(outcome()).toContain('Ana Ruiz’s booking has been cancelled, so there is nothing to mark.');
      expect(text()).toContain('Booked (1)');
      // It stays while others are marked.
      radio('Ben Cole', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK_BEN, {});
      expect(outcome()).toContain('Ana Ruiz’s booking has been cancelled');
    });

    it('drops what was said once a later read shows the mark that was pressed', async () => {
      await press(roster([ana, ben], {}, true));
      await lose(MARK);
      await answer(ROSTER, roster([ana, ben], {}, true));
      expect(note()).toContain('We’re not sure yet');
      // A refused mark of somebody else has the roster read again.
      radio('Ben Cole', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      await answer(MARK_BEN, problem('booking-not-confirmed', 422), 422);
      await answer(ROSTER, roster([{ ...ana, attendance: 'ATTENDED' }], {}, true));
      expect(note()).toBeUndefined();
      expect(TestBed.inject(LostAnswers).has('s1', 'mark b1 ATTENDED')).toBe(false);
    });

    const pointer = (id = 'b1') => element.querySelector(`[data-booking="${id}"] .mark-pointer`)?.textContent?.trim();

    it('points from the pressed buttons to what is said above the list (design N1)', async () => {
      await press(roster([ana, ben], {}, true));
      await answer(MARK, problem('attendance-window-closed', 422), 422);
      await answer(ROSTER, roster([ana, ben], { started: true }));
      expect(pointer()).toBe('Not saved. See the message above the list.');
      expect(pointer('b2')).toBeUndefined();
    });

    it('does not say "Not saved" by the buttons where the colleague can’t be sure', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      const request = await take(MARK);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
      request.flush({ bookingId: 'b1', value: 'ATTENDED' });
      await settle();
      expect(pointer()).toBe('Not sure it was saved. See the message above the list.');
      await lists(roster([ana], {}, true));
    });

    it('reads the roster again for the colleague who has signed in (m3)', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, mira);
      const request = await take(MARK);
      const read = TestBed.inject(AuthStore).refresh();
      await answer(ME, jo);
      await read;
      for (const waitingRead of matching(WAITLIST)) waitingRead.flush(pageOf([]));
      request.flush({ bookingId: 'b1', value: 'ATTENDED' });
      await settle();
      await answer(ROSTER, roster([{ ...ana, attendance: 'ATTENDED' }], {}, true));
      expect(radio('Ana Ruiz', 'ATTENDED').checked).toBe(true);
    });

    it('sends nothing when the session check gets no answer (m7)', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await lose(ME);
      backend.expectNone(MARK);
      expect(note()).toContain('Ana Ruiz is still marked Not marked. Try again.');
    });

    it('goes to the signed-out page when the session has ended (m7)', async () => {
      await render(roster([ana], {}, true));
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      await answer(ME, problem('unauthenticated', 401), 401);
      backend.expectNone(MARK);
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/signed-out'], expect.anything());
    });

    it('reads the roster again after a refused mark, and then shows it read-only (m7)', async () => {
      await press();
      radio('Ana Ruiz', 'ATTENDED').focus();
      await answer(MARK, problem('attendance-window-closed', 422), 422);
      await answer(ROSTER, roster([ana], { started: true }));
      expect(element.querySelectorAll('input[type="radio"]')).toHaveLength(0);
      expect(outcome()).toContain('The 7-day window to change attendance has ended.');
      // The buttons have gone: the focus stays with the person, not at the top of the page.
      await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Ana Ruiz'));
    });

    it('reads a success it can’t understand back, and claims what it shows (m4)', async () => {
      await press();
      (await take(MARK)).error(new ProgressEvent('error'), { status: 200, statusText: 'x' });
      await settle();
      await answer(ROSTER, roster([{ ...ana, attendance: 'ATTENDED' }], {}, true));
      expect(status()).toBe('Ana Ruiz marked Attended. No answer came back at first, so we checked.');
    });

    it('keeps the chip’s place once marked, so that the buttons don’t move (D2, D9)', async () => {
      compact = true;
      await render(roster([ana, { ...ben, attendance: 'NO_SHOW' }], {}, true));
      const chip = (id: string) => element.querySelector(`[data-booking="${id}"] .name-line app-status-chip`);
      expect(chip('b1')?.classList).not.toContain('gone');
      expect(chip('b2')?.classList).toContain('gone');
      // "Saving…" takes the chip's place, so that no line of its own is needed.
      radio('Ana Ruiz', 'ATTENDED').click();
      await settle();
      expect(chip('b1')?.classList).toContain('gone');
      expect(element.querySelector('[data-booking="b1"] .mark-state .saving')?.textContent).toBe('Saving…');
      expect(element.querySelector('app-attendance-mark')?.textContent).not.toContain('Saving…');
      TestBed.resetTestingModule();
      document.body.replaceChildren();
      await render(roster([ana], { started: true }));
      expect(element.querySelectorAll('[data-booking="b1"] app-status-chip')).toHaveLength(1);
    });

    it('on a narrow screen puts the closed actions and their reason after the lists (D3)', async () => {
      compact = true;
      await render(roster([ana], {}, true));
      const waitlistSection = element.querySelector('app-roster-waitlist') as HTMLElement;
      const reason = element.querySelector('#closed-reason') as HTMLElement;
      expect(waitlistSection.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(element.querySelectorAll('button.closed-action')).toHaveLength(3);
      expect(element.querySelector('app-page-header button')).toBeNull();
      const card = element.querySelector('[data-booking="b1"]') as HTMLElement;
      expect([...card.children].map((child) => child.classList[0] ?? child.tagName).slice(0, 2)).toEqual([
        'name-line',
        'card-marks',
      ]);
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

    // The announcer has one text for the whole app: with a fast answer "Booking…" is cleared after the result is in it.
    it.each([
      ['keeps the result', 201, 0],
      ['clears "Booking…" where nothing was booked', 503, 1],
    ])('%s, however fast the answer comes', async (_case, status, cleared) => {
      await open();
      await choose();
      const announcer = TestBed.inject(LiveAnnouncer);
      let written: () => void = () => undefined;
      vi.spyOn(announcer, 'announce')
        .mockResolvedValue()
        .mockReturnValueOnce(new Promise((resolve) => (written = resolve)));
      const clear = vi.spyOn(announcer, 'clear');
      await press();
      await answer(BOOK, status === 201 ? { id: 'b9' } : problem('busy', status), status);
      if (status === 201) await vi.waitFor(() => expect(dialog()).toBeNull());
      written();
      await settle();
      expect(clear).toHaveBeenCalledTimes(cleared);
    });

    it('says when nobody matches, and offers no account (AC-24.5)', async () => {
      await open();
      await type('zed');
      await answer(SEARCH, { content: [] });
      expect(said()).toContain(
        'No customer found. Check the spelling, with any accents, or search by email address. New customers need to sign up themselves.',
      );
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
      expect(status()).toBe('Cara Diaz is booked. We’re sending them an email.');
      // Said by the announcer, which no dialog hides: NVDA missed a live region that was hidden behind the dialog.
      const announcer = document.querySelector('.cdk-live-announcer-element');
      await vi.waitFor(() => expect(announcer?.textContent).toBe(status()));
      expect(element.querySelector('.saved')?.closest('[role="status"], [aria-live]')).toBeNull();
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
      await open(roster([ana], full), [
        waiting('w0', 1, 'Jo Mbeki'),
        waiting('w1', 2, 'Cara Diaz', { customer: { ...match, phone: null } }),
      ]);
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
      // Nothing went wrong: a warning, with the new action filled and the focus on the way back (D6).
      expect(primary()?.className).toContain('mat-mdc-unelevated-button');
      expect(dialog().querySelector('.notice')?.classList).toContain('unsure');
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
      // Said once, by the notice (design N5).
      expect(said().match(/has closed/g)).toHaveLength(1);
      expect(said()).toContain('10:00 AM EST. Full.');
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

    const failReads = async () => {
      for (let round = 0; round < 4; round++) {
        for (const url of [ROSTER, WAITLIST]) {
          for (const request of matching(url)) {
            if (!request.cancelled) request.flush(null, { status: 500, statusText: 'x' });
          }
        }
        await settle();
      }
    };

    it('still books after a lost connection that left nothing readable (M1)', async () => {
      await open();
      await choose();
      await press();
      await lose(BOOK);
      await failReads();
      expect(said()).toContain('We couldn’t confirm whether Cara Diaz was booked.');
      expect(primary()).not.toBeNull();
      primary()?.click();
      await settle();
      await answer(ME, mira);
      expect(matching(ROSTER)).toHaveLength(1);
    });

    it('still books when only the read on opening failed (M1)', async () => {
      await render(roster([ana]));
      element.querySelector<HTMLButtonElement>('button.book')?.click();
      await settle();
      await failReads();
      await vi.waitFor(() => expect(dialog().querySelector('app-book-for-customer-dialog.opening')).toBeNull(), {
        timeout: 2000,
      });
      await choose();
      primary()?.click();
      await settle();
      await answer(ME, mira);
      await answer(ROSTER, roster([ana]));
      await answer(WAITLIST, pageOf([]));
      expect((await take(BOOK)).request.body).toEqual({ customerId: 'u9' });
    });

    it('drops the chosen customer when the search text changes (m7)', async () => {
      await open();
      await choose();
      expect(primary()).not.toBeNull();
      await type('cara');
      await answer(SEARCH, { content: [match] });
      expect(primary()).toBeNull();
      expect(dialog().querySelector<HTMLInputElement>('input[type="radio"]')?.checked).toBe(false);
    });

    it('sends nothing when the session check gets no answer (m7)', async () => {
      await open();
      await choose();
      primary()?.click();
      await settle();
      await lose(ME);
      backend.expectNone(ROSTER);
      backend.expectNone(BOOK);
      expect(said()).toContain('nothing was sent. Cara Diaz was not booked.');
    });

    it('books nothing when the class can’t be read (m7)', async () => {
      await open();
      await choose();
      primary()?.click();
      await settle();
      await answer(ME, mira);
      await failReads();
      backend.expectNone(BOOK);
      expect(said()).toContain('We couldn’t check the class, so nothing was sent. Cara Diaz was not booked.');
    });

    it('takes a success it can’t read as unknown, not as a refusal (m4)', async () => {
      await open();
      await choose();
      await press();
      (await take(BOOK)).error(new ProgressEvent('error'), { status: 201, statusText: 'x' });
      await settle();
      await lists(roster([ana]));
      expect(said()).toContain('We’re not sure yet');
      expect(said()).not.toContain('was not booked');
      expect(TestBed.inject(LostAnswers).has('s1', 'staff-book k1 u9')).toBe(true);
    });

    it('reads back a place on the waitlist whose answer is empty (m4)', async () => {
      await open(roster([ana], full));
      await choose();
      await press(roster([ana], full));
      (await take(JOIN)).flush(null, { status: 201, statusText: 'x' });
      await settle();
      const entry = waiting('w9', 1, 'Cara Diaz', { customer: { ...match, phone: null }, source: 'STAFF' });
      await lists(roster([ana], full), [entry]);
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await lists(roster([ana], full), [entry]);
      expect(status()).toBe('Cara Diaz is number 1 on the waitlist. No answer came back at first, so we checked.');
    });

    it('says nothing of seats once nothing can be booked (design N5)', async () => {
      await open();
      await choose();
      await press();
      await answer(BOOK, problem('class-cancelled', 422), 422);
      await lists(roster([ana]));
      expect(said()).toContain('Pinch pots has been cancelled');
      expect(said()).not.toContain('seats left');
    });

    it('names what it is doing, and says the short-search hint only once (D10, D12)', async () => {
      await open(roster([ana], full));
      await type('ca');
      expect(dialog().querySelector('.found')?.classList).toContain('visually-hidden');
      await choose();
      expect(dialog().querySelector('.found')?.classList).not.toContain('visually-hidden');
      primary()?.click();
      await settle();
      expect(dialog().querySelector('mat-progress-bar')?.getAttribute('aria-label')).toBe('Adding to the waitlist');
    });

    it('reads the list again for the colleague who has signed in (m3)', async () => {
      await open();
      await choose();
      primary()?.click();
      await settle();
      await answer(ME, jo);
      for (const request of matching(WAITLIST)) request.flush(pageOf([]));
      await answer(ROSTER, roster([ana, ben]));
      await lists(roster([ana, ben]));
      expect(text()).toContain('Booked (2)');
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
      expect(status()).toBe(
        'Cara Diaz is booked. We’re sending them an email. No answer came back at first, so we checked.',
      );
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
