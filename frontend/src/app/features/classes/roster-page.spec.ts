import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, Roster, RosterBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { StudioStore } from '../../core/studio/studio-store';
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

  it('lists the booked customers with contact links and the count (AC-22.1)', async () => {
    await render();
    await answer(ROSTER, roster([ana, ben]));
    expect(text()).toContain('2 / 6 booked');
    expect(text()).toContain('Booked (2)');
    expect(element.querySelector('a[href="mailto:b1@example.com"]')).not.toBeNull();
    expect(element.querySelector('a[href="tel:5550142"]')).not.toBeNull();
    expect(text()).toContain('No phone number');
    expect(cancelButtons()[0].textContent?.replace(/\s+/g, ' ').trim()).toBe('Cancel booking: Ana Ruiz');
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

  it('takes the actions away once the class has started, and says why (AC-23.2)', async () => {
    await render();
    await answer(ROSTER, roster([ana], { started: true }));
    expect(cancelButtons()).toHaveLength(0);
    expect(text()).toContain('Closed because the class has started');
    const edit = element.querySelector('button[aria-describedby="closed-reason"]');
    expect(edit?.getAttribute('aria-disabled')).toBe('true');
  });

  it('answers "not found" for an unknown class', async () => {
    await render();
    await answer(ROSTER, { type: 'x/not-found', title: 'x', status: 404 }, 404);
    expect(element.querySelector('h1')?.textContent).toBe('We can’t find that page');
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
});
