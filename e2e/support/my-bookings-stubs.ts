import type { Page, Route } from '@playwright/test';
import { ANA, STUDIO, problem } from './booking-stubs';

/** Fixed answers for My bookings (SCR-08), in the shapes of docs/design/api/openapi.yaml. */
export function mine(id: string, title: string, startAt: string, over: Record<string, unknown> = {}) {
  const start = Date.parse(startAt);
  return {
    id,
    classInfo: {
      id: `class-${id}`,
      title,
      startAt,
      endAt: new Date(start + 7_200_000).toISOString(),
      teacherName: 'Mira Chen',
      status: 'SCHEDULED',
    },
    status: 'CONFIRMED',
    source: 'SELF',
    bookedAt: '2027-01-04T15:00:00Z',
    cancelBy: new Date(start - 86_400_000).toISOString(),
    cancellableOnline: true,
    ...over,
  };
}

export type Mine = ReturnType<typeof mine>;

export const cancelledByCustomer = (booking: Mine): Mine => ({
  ...booking,
  status: 'CANCELLED_BY_CUSTOMER',
  cancellableOnline: false,
});

export interface MyBookingsStubs {
  user: typeof ANA | null;
  upcoming: Mine[];
  past: Mine[];
  /** Ids of the cancellations sent. */
  sent: string[];
  /** How the next cancellation of `booking` is answered; the default cancels it. */
  cancel: (route: Route, booking: Mine) => Promise<unknown>;
  /** Makes `booking` cancelled by this customer, on the server only. */
  drop: (booking: Mine) => Mine;
}

/** Stubs every call My bookings makes. Change the returned object to change what the server says next. */
export async function stubMyBookings(page: Page, over: Partial<MyBookingsStubs> = {}): Promise<MyBookingsStubs> {
  const stubs: MyBookingsStubs = {
    user: ANA,
    upcoming: [],
    past: [],
    sent: [],
    drop: (booking) => {
      const cancelled = cancelledByCustomer(booking);
      stubs.upcoming = stubs.upcoming.filter((each) => each.id !== booking.id);
      stubs.past = [cancelled, ...stubs.past.filter((each) => each.id !== booking.id)];
      return cancelled;
    },
    cancel: (route, booking) => route.fulfill({ json: stubs.drop(booking) }),
    ...over,
  };
  const item = (booking: Mine) => ({
    kind: 'BOOKING',
    id: booking.id,
    classInfo: booking.classInfo,
    sortAt: booking.classInfo.startAt,
    booking,
    waitlistEntry: null,
  });
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    const one = /^\/me\/bookings\/([^/]+)(\/cancel)?$/.exec(path);
    if (one) {
      const booking = [...stubs.upcoming, ...stubs.past].find((each) => each.id === one[1]);
      if (!booking) return problem(route, 404, 'not-found');
      if (!one[2]) return route.fulfill({ json: booking });
      stubs.sent.push(booking.id);
      return stubs.cancel(route, booking);
    }
    switch (`${request.method()} ${path}`) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204, body: '' });
      case 'GET /auth/me':
        return stubs.user ? route.fulfill({ json: stubs.user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({ json: STUDIO });
      // "See the schedule" leads there.
      case 'GET /classes':
        return route.fulfill({ json: { content: [], page: { number: 0, size: 20, totalElements: 0, totalPages: 0 } } });
      case 'GET /me/booking-items': {
        const all = url.searchParams.get('scope') === 'PAST' ? stubs.past : stubs.upcoming;
        const number = Number(url.searchParams.get('page'));
        const size = Number(url.searchParams.get('size'));
        return route.fulfill({
          json: {
            content: all.slice(number * size, (number + 1) * size).map(item),
            page: { number, size, totalElements: all.length, totalPages: Math.ceil(all.length / size) },
          },
        });
      }
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
