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
  attendance: null,
});

export interface RosterStubs {
  user: typeof MIRA | null;
  bookings: ReturnType<typeof booked>[];
  started: boolean;
  /** How many are on the waitlist. */
  waiting: number;
  title: string;
  sent: string[];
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
      capacity: 6,
      confirmedCount: stubs.status === 'CANCELLED' ? 0 : stubs.bookings.length,
      waitingCount: stubs.waiting,
      status: stubs.status,
      started: stubs.started,
      priceUsd: '35.00',
    });
    switch (`${request.method()} ${path}`) {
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
            attendanceWindow: { opensAt: '2027-01-16T15:00:00Z', closesAt: '2027-01-23T15:00:00Z', open: false },
          },
        });
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
