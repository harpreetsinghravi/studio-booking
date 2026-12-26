import type { Page, Route } from '@playwright/test';

/**
 * Fixed answers in the shapes of docs/design/api/openapi.yaml, for the states of the class page that a real server
 * can't be brought into from a browser (a lost answer, a busy database, a class that starts while the page is open) and
 * for pictures that are the same on every run.
 */
export const CLASS_PATH = '/classes/c1';
export const NOW = new Date('2027-01-04T15:00:00Z');

export const ANA = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
export const BEN = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

export const classDetails = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  title: 'Pinch pots',
  description: 'Small pots, made by hand. Glaze them in your colour.',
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

export const myBooking = {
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

export const place = (position: number | null = 1, over: Record<string, unknown> = {}) => ({
  id: 'e1',
  classInfo: myBooking.classInfo,
  status: 'WAITING',
  position,
  waitlistOpen: true,
  joinedAt: '2027-01-04T15:00:00Z',
  endedAt: null,
  promotedBookingId: null,
  ...over,
});

/** A class with no seat left and its waitlist open. */
export const fullClass = (over: Record<string, unknown> = {}) =>
  classDetails({ seatsLeft: 0, availability: 'FULL', waitlistOpen: true, ...over });

export const cancelledBooking = { ...myBooking, status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false };

export const STUDIO = {
  name: 'Fig Street Pottery',
  addressLines: ['41 Fig Street', 'Brooklyn, NY 11201'],
  phone: '(212) 555-0147',
  email: 'hello@example.com',
  timeZone: 'America/New_York',
};

export const problem = (route: Route, status: number, slug: string) =>
  route.fulfill({ status, contentType: 'application/problem+json', json: { type: `x/${slug}`, title: 'x', status } });

export interface ClassPageStubs {
  /** Who `/auth/me` names; null for a visitor or an ended session. */
  user: typeof ANA | null;
  details: ReturnType<typeof classDetails>;
  booking: typeof myBooking | null;
  /** The customer's waiting place on this class's waitlist. */
  entry: ReturnType<typeof place> | null;
  /** Each POST /me/waitlist-entries, in order. */
  joins: unknown[];
  /** How the next join is answered; the default puts the customer first in line. */
  join: (route: Route) => Promise<unknown>;
  /** Each POST …/leave, by entry id. */
  leaves: string[];
  /** How the next leaving is answered; the default leaves. */
  leave: (route: Route) => Promise<unknown>;
  /** Each POST /me/bookings, in order. */
  sent: unknown[];
  /** How the next POST is answered; the default books the seat. */
  book: (route: Route) => Promise<unknown>;
  /** Each POST …/cancel, by booking id. */
  cancels: string[];
  /** How the next cancellation is answered; the default cancels it. */
  cancel: (route: Route) => Promise<unknown>;
}

/** Stubs every call the class page makes. Change the returned object to change what the server says next. */
export async function stubClassPage(page: Page, over: Partial<ClassPageStubs> = {}): Promise<ClassPageStubs> {
  const stubs: ClassPageStubs = {
    user: ANA,
    details: classDetails(),
    booking: null,
    entry: null,
    joins: [],
    join: (route) => {
      stubs.entry = place(1);
      return route.fulfill({ status: 201, json: stubs.entry });
    },
    leaves: [],
    leave: (route) => {
      stubs.entry = null;
      return route.fulfill({ json: place(null, { status: 'LEFT' }) });
    },
    sent: [],
    book: (route) => {
      stubs.booking = myBooking;
      stubs.details = classDetails({ seatsLeft: 0, availability: 'FULL' });
      return route.fulfill({ status: 201, json: myBooking });
    },
    cancels: [],
    cancel: (route) => {
      stubs.booking = null;
      stubs.details = classDetails({ seatsLeft: 1 });
      return route.fulfill({ json: cancelledBooking });
    },
    ...over,
  };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    switch (`${request.method()} ${path}`) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204, body: '' });
      case 'GET /auth/me':
        return stubs.user ? route.fulfill({ json: stubs.user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({ json: STUDIO });
      case 'GET /classes/c1':
        return route.fulfill({ json: stubs.details });
      case 'GET /me/class-states/c1':
        return route.fulfill({ json: { classId: 'c1', booking: stubs.booking, waitlistEntry: stubs.entry } });
      case 'POST /me/waitlist-entries':
        stubs.joins.push(request.postDataJSON());
        return stubs.join(route);
      case 'GET /me/waitlist-entries/e1':
        return route.fulfill({ json: stubs.entry ?? place(null, { status: 'LEFT' }) });
      case 'POST /me/waitlist-entries/e1/leave':
        stubs.leaves.push('e1');
        return stubs.leave(route);
      case 'POST /me/bookings':
        stubs.sent.push(request.postDataJSON());
        return stubs.book(route);
      case 'GET /me/bookings/b1':
        return route.fulfill({ json: stubs.booking ?? cancelledBooking });
      case 'POST /me/bookings/b1/cancel':
        stubs.cancels.push('b1');
        return stubs.cancel(route);
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
