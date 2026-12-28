import type { Page, Route } from '@playwright/test';
import { STUDIO, problem } from './booking-stubs';

/** Fixed answers for the class roster (SCR-13), in the shapes of docs/design/api/openapi.yaml. */
export const MIRA = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
export const ROSTER_PATH = '/office/classes/k1';

export const booked = (bookingId: string, name: string, phone: string | null = null) => ({
  bookingId,
  customer: {
    id: `c-${bookingId}`,
    name,
    email: `${name.split(' ')[0].toLowerCase()}@example.com`,
    phone,
  },
  bookedAt: '2027-01-04T14:12:00Z',
  source: 'SELF',
  attendance: null as 'ATTENDED' | 'NO_SHOW' | null,
});

/** A place on the waitlist; `source` says who added it. */
export const waiter = (entryId: string, position: number, name: string, phone: string | null = null) => ({
  entryId,
  position,
  customer: {
    id: `c-${entryId}`,
    name,
    email: `${name.split(' ')[0].toLowerCase()}@example.com`,
    phone,
  } as { id: string; name: string; email: string; phone: string | null } | null,
  joinedAt: '2027-01-05T15:00:00Z',
  source: 'SELF' as 'SELF' | 'STAFF',
});

/** A customer the search can find. */
export const CARA = { id: 'u9', name: 'Cara Diaz', email: 'cara@example.com' };

export interface RosterStubs {
  user: typeof MIRA | null;
  bookings: ReturnType<typeof booked>[];
  started: boolean;
  /** How many are on the waitlist. */
  waiting: number;
  /** Who they are; `null`: made up, as many as `waiting`. */
  waitlist: ReturnType<typeof waiter>[] | null;
  /** While the class has started: whether marks can still be set (RULE-12). */
  windowOpen: boolean;
  capacity: number;
  customers: (typeof CARA)[];
  /** How a mark is answered; the default saves it. */
  mark: (route: Route, bookingId: string, value: 'ATTENDED' | 'NO_SHOW') => Promise<unknown>;
  /** How booking for a customer is answered; the default books. */
  book: (route: Route, customerId: string) => Promise<unknown>;
  /** How adding to the waitlist is answered; the default adds. */
  join: (route: Route, customerId: string) => Promise<unknown>;
  title: string;
  sent: string[];
  entries: () => ReturnType<typeof waiter>[];
  cancel: (route: Route, bookingId: string) => Promise<unknown>;
  status: 'SCHEDULED' | 'CANCELLED';
  /** Each POST …/cancel of the class itself. */
  classCancels: number;
  /** How the next one is answered; the default cancels the class. */
  cancelClass: (route: Route) => Promise<unknown>;
}

export async function stubRoster(page: Page, over: Partial<RosterStubs> = {}): Promise<RosterStubs> {
  const stubs: RosterStubs = {
    user: MIRA,
    bookings: [booked('b1', 'Ana Ruiz', '555-0142'), booked('b2', 'Ben Okafor')],
    started: false,
    waiting: 0,
    waitlist: null,
    windowOpen: true,
    capacity: 6,
    customers: [CARA],
    mark: (route, bookingId, value) => {
      stubs.bookings = stubs.bookings.map((each) =>
        each.bookingId === bookingId ? { ...each, attendance: value } : each,
      );
      return route.fulfill({
        json: { bookingId, value, firstMarkedAt: '2027-01-16T15:05:00Z', updatedAt: '2027-01-16T15:05:00Z' },
      });
    },
    book: (route, customerId) => {
      const customer = stubs.customers.find((each) => each.id === customerId)!;
      stubs.bookings = [
        ...stubs.bookings,
        { ...booked('b9', customer.name), source: 'STAFF', customer: { ...customer, phone: null } },
      ];
      return route.fulfill({ status: 201, json: { id: 'b9' } });
    },
    join: (route, customerId) => {
      const customer = stubs.customers.find((each) => each.id === customerId)!;
      const entry = {
        ...waiter('w9', stubs.entries().length + 1, customer.name),
        customer: { ...customer, phone: null },
        source: 'STAFF' as const,
      };
      stubs.waitlist = [...stubs.entries(), entry];
      stubs.waiting = stubs.waitlist.length;
      return route.fulfill({ status: 201, json: entry });
    },
    entries: () =>
      stubs.waitlist ??
      Array.from({ length: stubs.waiting }, (_, i) =>
        waiter(`w${i + 1}`, i + 1, ['Jo Mbeki', 'Kit Lane'][i] ?? `Guest ${i + 1}`),
      ),
    title: 'Pinch pots',
    sent: [],
    status: 'SCHEDULED',
    classCancels: 0,
    cancelClass: (route) => {
      const answer = {
        classId: 'k1',
        status: 'CANCELLED',
        cancelledBookings: stubs.bookings.length,
        cancelledWaitlistEntries: stubs.waiting,
      };
      // The server goes on listing who was booked when the class was cancelled (AC-31.5); the counts are 0.
      Object.assign(stubs, { status: 'CANCELLED', waiting: 0 });
      return route.fulfill({ json: answer });
    },
    cancel: (route, bookingId) => {
      stubs.bookings = stubs.bookings.filter((each) => each.bookingId !== bookingId);
      return route.fulfill({ json: { id: bookingId } });
    },
    ...over,
  };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const cancel = /^\/staff\/bookings\/([^/]+)\/cancel$/.exec(path);
    if (cancel) {
      stubs.sent.push(cancel[1]);
      return stubs.cancel(route, cancel[1]);
    }
    const classInfo = () => ({
      id: 'k1',
      title: stubs.title,
      startAt: '2027-01-16T15:00:00Z',
      startLocal: '2027-01-16T10:00',
      durationMinutes: 120,
      teacherName: 'Mira Chen',
      promotionCutoff: '2027-01-16T13:00:00Z',
      capacity: stubs.capacity,
      confirmedCount: stubs.status === 'CANCELLED' ? 0 : stubs.bookings.length,
      waitingCount: stubs.status === 'CANCELLED' ? 0 : (stubs.waitlist?.length ?? stubs.waiting),
      status: stubs.status,
      started: stubs.started,
      priceUsd: '35.00',
    });
    const mark = /^\/staff\/bookings\/([^/]+)\/attendance$/.exec(path);
    if (mark) {
      const { value } = request.postDataJSON() as { value: 'ATTENDED' | 'NO_SHOW' };
      stubs.sent.push(`${mark[1]} ${value}`);
      return stubs.mark(route, mark[1], value);
    }
    const customerId = () => (request.postDataJSON() as { customerId: string }).customerId;
    switch (`${request.method()} ${path}`) {
      case 'GET /staff/classes/k1/waitlist': {
        const content = stubs.entries();
        return route.fulfill({
          json: {
            content,
            page: { number: 0, size: 100, totalElements: content.length, totalPages: content.length ? 1 : 0 },
          },
        });
      }
      // The class list's teacher filter.
      case 'GET /staff/teachers':
        return route.fulfill({ json: { content: [{ id: MIRA.id, name: MIRA.name, role: 'TEACHER' }] } });
      case 'GET /staff/customers': {
        const q = (new URL(request.url()).searchParams.get('q') ?? '').toLowerCase();
        return route.fulfill({
          json: { content: stubs.customers.filter((each) => `${each.name} ${each.email}`.toLowerCase().includes(q)) },
        });
      }
      case 'POST /staff/classes/k1/bookings':
        stubs.sent.push(`book ${customerId()}`);
        return stubs.book(route, customerId());
      case 'POST /staff/classes/k1/waitlist-entries':
        stubs.sent.push(`join ${customerId()}`);
        return stubs.join(route, customerId());
      case 'GET /staff/classes/k1':
        return route.fulfill({ json: classInfo() });
      case 'POST /staff/classes/k1/cancel':
        stubs.classCancels++;
        return stubs.cancelClass(route);
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204, body: '' });
      case 'GET /auth/me':
        return stubs.user ? route.fulfill({ json: stubs.user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({ json: STUDIO });
      case 'GET /staff/classes/k1/roster':
        return route.fulfill({
          json: {
            classInfo: classInfo(),
            bookings: stubs.bookings,
            attendanceWindow: {
              opensAt: '2027-01-16T15:00:00Z',
              closesAt: '2027-01-23T15:00:00Z',
              open: stubs.started && stubs.windowOpen,
            },
          },
        });
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
