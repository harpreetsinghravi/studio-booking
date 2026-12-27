import { BreakpointObserver } from '@angular/cdk/layout';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { client } from '../../api/client.gen';
import type { CurrentUser, Roster, RosterBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { StudioStore } from '../../core/studio/studio-store';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { RosterPage } from './roster-page';

const mira: CurrentUser = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };

const row = (bookingId: string, name: string, phone: string | null): RosterBooking => ({
  bookingId,
  customer: { id: `c-${bookingId}`, name, email: `${bookingId}@example.com`, phone },
  bookedAt: '2027-01-04T15:00:00Z',
  source: 'SELF',
  attendance: null,
});
const roster = (bookings: RosterBooking[], over: Partial<Roster['classInfo']> = {}): Roster => ({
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
    started: false,
    priceUsd: '35.00',
    ...over,
  },
  bookings,
  attendanceWindow: { opensAt: '2027-01-16T15:00:00Z', closesAt: '2027-01-23T15:00:00Z', open: false },
});
const ana = row('b1', 'Ana Ruiz', '555-0142');
const ben = row('b2', 'Ben Cole', null);
const jo: CurrentUser = { ...mira, id: 's2', name: 'Jo Park', email: 'jo@example.com' };
const cleo: CurrentUser = {
  id: 'u9',
  name: 'Cleo Diaz',
  email: 'cleo@example.com',
  role: 'CUSTOMER',
  status: 'ACTIVE',
};

const ROSTER = '/api/v1/staff/classes/k1/roster';
const CANCEL = '/api/v1/staff/bookings/b1/cancel';

describe('RosterPage (SCR-13; US-22, US-23)', () => {
  let backend: HttpTestingController;
  let element: HTMLElement;

  async function settle() {
    for (let round = 0; round < 4; round++) {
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
  const answer = async (url: string, body: object, status = 200) => {
    (await take(url)).flush(body, { status, statusText: 'x' });
    await settle();
    await waitlist();
  };
  /** The waitlist follows the roster; it is empty here (roster-page-3c.spec.ts has the rest). */
  const waitlist = async () => {
    const asked = backend.match((request) => request.url.startsWith('/api/v1/staff/classes/k1/waitlist'));
    for (const request of asked) {
      if (!request.cancelled)
        request.flush({ content: [], page: { number: 0, size: 100, totalElements: 0, totalPages: 0 } });
    }
    if (asked.length) await settle();
  };

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        // A desk's width; the cards of narrower windows are tested in a browser.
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
    await answer('/api/v1/auth/me', mira);
    await signedIn;
    const fixture = TestBed.createComponent(RosterPage);
    fixture.componentRef.setInput('id', 'k1');
    element = fixture.nativeElement;
    document.body.append(element);
  }

  afterEach(() => document.body.replaceChildren());

  const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
  const cancelButtons = () => [...element.querySelectorAll<HTMLButtonElement>('.cancel-button')];
  const dialog = () => document.querySelector('mat-dialog-container');
  const confirm = async () => {
    cancelButtons()[0].click();
    await settle();
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === 'Cancel booking')?.click();
    await settle();
    await vi.waitFor(() => expect(dialog()).toBeNull());
  };
  const outcome = () => element.querySelector('app-outcome')?.textContent?.replace(/\s+/g, ' ').trim();

  // ADR-003: one text for before and after the closing, whatever this device's clock says.
  it.each(['2020-01-01T00:00:00Z', '2031-01-01T00:00:00Z'])(
    'asks by what cancelling does with people waiting, on a device that thinks it is %s (RULE-07, RULE-08)',
    async (now) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date(now));
        await render();
        // The server's moment, not one worked out from the start (RULE-08).
        const times = { startAt: '2027-01-15T23:30:00Z', promotionCutoff: '2027-01-15T21:30:00Z' };
        await answer(ROSTER, roster([ana], { waitingCount: 2, ...times }));
        cancelButtons()[0].click();
        await settle();
        expect(dialog()?.querySelector('p')?.textContent).toBe(
          'Ana will be emailed and the seat goes to the next person on the waitlist. If the waitlist has closed (Fri 15 Jan, 4:30 PM EST), the seat becomes free to book instead.',
        );
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('lists the booked customers with contact links and the count (AC-22.1)', async () => {
    await render();
    await answer(ROSTER, roster([ana, ben]));
    expect(text()).toContain('2 / 6 booked');
    expect(text()).toContain('Booked (2)');
    expect(element.querySelector('a[href="mailto:b1@example.com"]')).not.toBeNull();
    expect(element.querySelector('a[href="tel:5550142"]')).not.toBeNull();
    expect(text()).toContain('No phone number');
    expect(cancelButtons()[0].getAttribute('aria-label')).toBe('Cancel booking: Ana Ruiz');
  });

  it('says when nobody has booked (AC-22.2)', async () => {
    await render();
    await answer(ROSTER, roster([]));
    expect(text()).toContain('No one has booked yet');
  });

  it('shows "Former customer" without contact details or cancelling (AC-37.2)', async () => {
    await render();
    await answer(ROSTER, roster([{ ...ana, customer: null }]));
    expect(text()).toContain('Former customer');
    expect(cancelButtons()).toHaveLength(0);
  });

  it('offers cancelling the class before it starts, and shows how many wait (SCR-13)', async () => {
    await render();
    await answer(ROSTER, roster([ana], { waitingCount: 2 }));
    expect(element.querySelector('.cancel-class')?.textContent?.trim()).toBe('Cancel class');
    expect(text()).toContain('Waiting2');
  });

  // D4: the roster has not been read again yet, and nothing on it still says "Scheduled".
  it('shows the class as Cancelled at once, whatever the counts say', async () => {
    await render();
    await answer(ROSTER, roster([ana], { waitingCount: 2 }));
    element.querySelector<HTMLButtonElement>('.cancel-class')?.click();
    await settle();
    // Already cancelled by a colleague: the dialog says so and closes.
    await answer('/api/v1/staff/classes/k1', { ...roster([ana]).classInfo, status: 'CANCELLED' });
    await vi.waitFor(() => {
      TestBed.tick();
      expect(element.querySelector('app-status-chip')?.textContent?.trim()).toContain('Cancelled');
    });
    expect(element.querySelector('.cancel-class')).toBeNull();
    expect(backend.match(ROSTER).length).toBeGreaterThan(0);
    TestBed.inject(MatDialog).closeAll();
  });

  it('takes the actions away once the class has started, and says why (AC-23.2)', async () => {
    await render();
    await answer(ROSTER, roster([ana], { started: true }));
    expect(cancelButtons()).toHaveLength(0);
    expect(text()).toContain('Closed because the class has started');
    const closed = [...element.querySelectorAll('button[aria-describedby="closed-reason"]')];
    expect(closed.map((button) => [button.textContent?.trim(), button.getAttribute('aria-disabled')])).toEqual([
      ['Edit class', 'true'],
      ['Cancel class', 'true'],
      ['Book for a customer', 'true'],
    ]);
    expect(text()).toContain('it can’t be edited, cancelled or booked into');
  });

  it('answers "not found" for an unknown class', async () => {
    await render();
    await answer(ROSTER, { type: 'x/not-found', title: 'x', status: 404 }, 404);
    expect(element.querySelector('h1')?.textContent).toBe('We can’t find that class');
    expect(text()).toContain('The link may be old or mistyped.');
    expect(text()).not.toContain('schedule');
  });

  it('asks by name, cancels and takes the row away (AC-23.1)', async () => {
    await render();
    await answer(ROSTER, roster([ana, ben]));
    cancelButtons()[0].click();
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Cancel Ana Ruiz’s booking for Pinch pots?');
    expect(dialog()?.textContent).toContain('Ana will be emailed and the seat becomes free to book.');
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === 'Keep booking')?.click();
    await settle();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    backend.expectNone(() => true);

    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana, ben]));
    await answer(CANCEL, { id: 'b1' });
    expect(outcome()).toContain('Ana Ruiz’s booking was cancelled.');
    expect(document.activeElement).toBe(element.querySelector('app-outcome'));
    expect(text()).toContain('1 / 6 booked');
    await answer(ROSTER, roster([ben]));
    expect(cancelButtons()).toHaveLength(1);
  });

  it.each([
    ['class-started', 422, 'The class has started, so Ana Ruiz’s booking was not cancelled.'],
    ['booking-not-confirmed', 422, 'Ana Ruiz’s booking had already been cancelled.'],
    ['busy', 503, 'The booking system is busy. Ana Ruiz is still booked.'],
  ] as const)('words the refusal %s', async (slug, status, said) => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    await answer(CANCEL, { type: `x/${slug}`, title: 'x', status }, status);
    expect(outcome()).toContain(said);
    backend.match(ROSTER).forEach((request) => request.flush(roster([])));
  });

  it('reads back a lost answer, and never sends it again without reading', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    (await take(CANCEL)).error(new ProgressEvent('error'));
    await settle();
    await answer(ROSTER, roster([ana]));
    expect(outcome()).toContain('Ana Ruiz still shows as booked.');

    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([]));
    backend.expectNone(CANCEL);
    expect(outcome()).toContain('Ana Ruiz’s booking was cancelled.');
  });

  it('lists by customer name, case and accents ignored, former customers last', async () => {
    await render();
    await answer(
      ROSTER,
      roster([
        { ...row('b4', 'x', null), customer: null },
        row('b3', 'zoe Park', null),
        row('b2', 'Émile Roux', null),
        row('b1', 'ben Cole', null),
        row('b5', 'Fay Lin', null),
      ]),
    );
    expect([...element.querySelectorAll('tbody th')].map((cell) => cell.textContent?.trim())).toEqual([
      'ben Cole',
      'Émile Roux',
      'Fay Lin',
      'zoe Park',
      'Former customer',
    ]);
  });

  it('disables every cancel button while one cancellation is under way (R9)', async () => {
    await render();
    await answer(ROSTER, roster([ana, ben]));
    await confirm();
    expect(cancelButtons().map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, {}, 500);
    expect(cancelButtons().map((button) => button.getAttribute('aria-disabled'))).not.toContain('true');
  });

  /** Another tab changed the session, and something of this page read it again. */
  const signIn = async (who: CurrentUser | null) => {
    const read = TestBed.inject(AuthStore).refresh();
    if (who) await answer('/api/v1/auth/me', who);
    else await answer('/api/v1/auth/me', { type: 'x/unauthenticated', title: 'x', status: 401 }, 401);
    await read;
    await settle();
  };
  /** As far as the cancel request, which stays unanswered. */
  const send = async () => {
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    return take(CANCEL);
  };
  const flush = async (request: TestRequest) => {
    request.flush({ id: 'b1' });
    await settle();
    backend.match(ROSTER).forEach((read) => !read.cancelled && read.flush(roster([])));
    await settle();
  };

  describe('when somebody else signs in (R6, R7, R8)', () => {
    it('before sending, another staff member: nothing was cancelled, and it says so', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      await confirm();
      await answer('/api/v1/auth/me', jo);
      backend.expectNone(CANCEL);
      expect(outcome()).toContain('You’re now signed in as Jo Park.');
      expect(outcome()).toContain('Nothing was cancelled.');
    });

    it.each([
      ['a customer', cleo],
      ['nobody', null],
    ] as const)('before sending, %s: nothing is sent and no name is kept', async (_name, who) => {
      await render();
      await answer(ROSTER, roster([ana]));
      await confirm();
      if (who) await answer('/api/v1/auth/me', who);
      else await answer('/api/v1/auth/me', { type: 'x/unauthenticated', title: 'x', status: 401 }, 401);
      backend.expectNone(CANCEL);
      expect(outcome()).toBeUndefined();
      expect(text()).not.toContain('Ana');
    });

    it('while sending, another staff member: not sure, and never "nothing was cancelled"', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      const request = await send();
      await signIn(jo);
      expect(outcome()).toContain('We couldn’t confirm whether Ana Ruiz’s booking was cancelled.');
      expect(outcome()).not.toContain('Nothing was cancelled.');
      await flush(request);
      expect(outcome()).toContain('We couldn’t confirm');
    });

    it.each([
      ['a customer', cleo],
      ['nobody', null],
    ] as const)('while sending, %s: the customer’s name is gone at once', async (_name, who) => {
      await render();
      await answer(ROSTER, roster([ana]));
      const request = await send();
      await signIn(who);
      expect(outcome()).toBeUndefined();
      expect(text()).not.toContain('Ana');
      await flush(request);
      expect(outcome()).toBeUndefined();
    });

    it('after it was done, the outcome goes: it must not read "Nothing was cancelled"', async () => {
      await render();
      await answer(ROSTER, roster([ana]));
      await flush(await send());
      expect(outcome()).toContain('Ana Ruiz’s booking was cancelled.');
      await signIn(jo);
      expect(outcome()).toBeUndefined();
      expect(text()).not.toContain('Nothing was cancelled.');
    });
  });

  it('never says a customer is still booked after an unanswered cancel, on the next press too', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    (await take(CANCEL)).error(new ProgressEvent('error'));
    await settle();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    await answer(CANCEL, { type: 'x/busy', title: 'x', status: 503 }, 503);
    expect(outcome()).toContain('We’re not sure yet');
    expect(outcome()).not.toContain('The booking system is busy. Ana Ruiz is still booked.');
  });

  describe('after a cancellation that got no answer (R1)', () => {
    async function loseOne() {
      await render();
      await answer(ROSTER, roster([ana]));
      await confirm();
      await answer('/api/v1/auth/me', mira);
      await answer(ROSTER, roster([ana]));
      (await take(CANCEL)).error(new ProgressEvent('error'));
      await settle();
      await answer(ROSTER, roster([ana]));
    }
    const retry = async (found: Roster) => {
      await confirm();
      await answer('/api/v1/auth/me', mira);
      await answer(ROSTER, found);
    };

    it('stays unsure when the class has been renamed, and when the try after that is refused', async () => {
      await loseOne();
      await retry(roster([ana], { title: 'Raku' }));
      expect(outcome()).toContain('We’re still not sure whether Ana Ruiz’s booking was cancelled.');
      expect(outcome()).not.toContain('Nothing was cancelled');
      await retry(roster([ana], { title: 'Raku' }));
      await answer(CANCEL, { type: 'x/busy', title: 'x', status: 503 }, 503);
      expect(outcome()).toContain('We’re not sure yet');
      expect(outcome()).not.toContain('Ana Ruiz is still booked. ');
    });

    it('stays unsure when the class has started', async () => {
      await loseOne();
      await retry(roster([ana], { started: true }));
      expect(outcome()).toContain('We’re not sure whether Ana Ruiz’s booking was cancelled.');
      expect(outcome()).not.toContain('was not cancelled.');
    });
  });

  // R8
  it('does not call a deleted class cancelled', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    element.querySelector<HTMLButtonElement>('.cancel-class')?.click();
    await settle();
    await answer('/api/v1/staff/classes/k1', { type: 'x/not-found', title: 'x', status: 404 }, 404);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(outcome()).toContain('Pinch pots has been deleted.');
    });
    expect(outcome()).toContain('Class deleted');
    expect(outcome()).not.toContain('Class cancelled');
    expect(backend.match(ROSTER)).toHaveLength(0);
    expect(element.querySelector('table')).toBeNull();
    TestBed.inject(MatDialog).closeAll();
  });

  // AC-31.5: the people booked when the class was cancelled, and no counts that would contradict them.
  it('lists who was booked when the class was cancelled, with contact details and no counts', async () => {
    await render();
    await answer(ROSTER, roster([ana, ben], { status: 'CANCELLED', confirmedCount: 0, waitingCount: 0 }));
    expect(element.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Booked when the class was cancelled (2)',
    );
    expect([...element.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Teacher', 'Price']);
    expect(element.querySelector('a[href="mailto:b1@example.com"]')).not.toBeNull();
    expect(element.querySelector('a[href^="tel:"]')?.textContent).toBe('555-0142');
    expect(cancelButtons()).toHaveLength(0);
    expect(element.querySelector('caption')?.textContent).toContain('when the class was cancelled');
  });

  it('says that nobody was booked on a cancelled class', async () => {
    await render();
    await answer(ROSTER, roster([], { status: 'CANCELLED', waitingCount: 0 }));
    expect(text()).toContain('This class has been cancelled. Nobody was booked on it.');
  });

  it('sends nothing for a booking that went with its class meanwhile', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana], { status: 'CANCELLED' }));
    backend.expectNone(CANCEL);
    expect(outcome()).toContain('Ana Ruiz’s booking had already been cancelled.');
    expect(text()).toContain('Ana Ruiz');
  });

  it('counts a cancellation for a customer as under way (SCR-17)', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    const actions = TestBed.inject(ActionsUnderWay);
    expect(actions.any).toBe(true);
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    await answer(CANCEL, {});
    await answer(ROSTER, roster([]));
    expect(actions.any).toBe(false);
  });

  it('after a lost answer, a booking that went with its class is "already cancelled", not "still booked"', async () => {
    await render();
    await answer(ROSTER, roster([ana]));
    await confirm();
    await answer('/api/v1/auth/me', mira);
    await answer(ROSTER, roster([ana]));
    (await take(CANCEL)).error(new ProgressEvent('error'));
    await answer(ROSTER, roster([ana], { status: 'CANCELLED' }));
    expect(outcome()).toContain('Ana Ruiz’s booking had already been cancelled.');
    expect(outcome()).not.toContain('still shows as booked');
  });
});
