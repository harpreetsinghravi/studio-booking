import type { Page, Route } from '@playwright/test';
import { ANA, BEN, STUDIO, problem } from './booking-stubs';

/** Fixed answers for My account (SCR-09), in the shapes of docs/design/api/openapi.yaml. */
export const ACCOUNT_PATH = '/my/account';
export const PASSWORD = 'terracotta glaze kiln 22';

export type User = typeof ANA;

export const profileOf = (user: User, over: Record<string, unknown> = {}) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: '555-0100' as string | null,
  status: 'ACTIVE',
  pendingEmail: null as string | null,
  createdAt: '2027-01-01T00:00:00Z',
  version: 1,
  ...over,
});

export const exportOf = (user: User) => ({
  exportedAt: '2027-01-04T15:00:00Z',
  account: {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: '555-0100',
    status: 'ACTIVE',
    signedUpAt: '2027-01-01T00:00:00Z',
  },
  bookings: [],
  waitlistEntries: [],
  attendanceMarks: [],
});

export interface AccountStubs {
  /** Who `/auth/me` names; null for no session. */
  user: User | null;
  /** The saved record of each account, and its version. */
  profiles: Record<string, ReturnType<typeof profileOf>>;
  bookings: number;
  places: number;
  /** Every change sent: the account it named, the version, and its body. */
  sent: { path: string; account?: string; match?: string; body: unknown }[];
  /** How the next read of the profile is answered. */
  read: (route: Route) => Promise<unknown>;
  /** How the next save is answered; the default saves. */
  save: (route: Route) => Promise<unknown>;
  /** How the download is answered; the default is the signed-in account's file. */
  download: (route: Route) => Promise<unknown>;
  /** How closing is answered; the default closes. */
  close: (route: Route) => Promise<unknown>;
  /** How a change of address is answered; the default stores it as waiting. */
  email: (route: Route) => Promise<unknown>;
  /** How a change of password is answered; the default changes it. */
  password: (route: Route) => Promise<unknown>;
}

/** Stubs every call My account makes. Change the returned object to change what the server says next. */
export async function stubAccount(page: Page, over: Partial<AccountStubs> = {}): Promise<AccountStubs> {
  const stubs: AccountStubs = {
    user: ANA,
    profiles: { [ANA.id]: profileOf(ANA), [BEN.id]: profileOf(BEN, { phone: null }) },
    bookings: 2,
    places: 1,
    sent: [],
    read: (route) => {
      const profile = stubs.profiles[stubs.user?.id ?? ''];
      if (!profile) return problem(route, 401, 'unauthenticated');
      return route.fulfill({ json: profile, headers: { ETag: `"${profile.version}"` } });
    },
    save: (route) => {
      const id = stubs.user!.id;
      const body = route.request().postDataJSON() as { name: string; phone: string | null };
      stubs.profiles[id] = { ...stubs.profiles[id]!, ...body, version: stubs.profiles[id]!.version + 1 };
      stubs.user = { ...stubs.user!, name: body.name };
      return route.fulfill({ json: stubs.profiles[id], headers: { ETag: `"${stubs.profiles[id].version}"` } });
    },
    download: (route) =>
      route.fulfill({
        json: exportOf(stubs.user!),
        headers: { 'Content-Disposition': 'attachment; filename="studio-booking-my-data-2027-01-04.json"' },
      }),
    close: (route) => {
      stubs.user = null;
      return route.fulfill({ status: 204, body: '' });
    },
    email: (route) => {
      const id = stubs.user!.id;
      const { newEmail } = route.request().postDataJSON() as { newEmail: string };
      stubs.profiles[id] = { ...stubs.profiles[id]!, pendingEmail: newEmail };
      return route.fulfill({ status: 202, body: '' });
    },
    password: (route) => route.fulfill({ status: 204, body: '' }),
    ...over,
  };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const call = `${request.method()} ${path}`;
    if (request.method() !== 'GET') {
      const headers = request.headers();
      stubs.sent.push({
        path,
        account: headers['x-account-id'],
        match: headers['if-match'],
        body: request.postDataJSON() as unknown,
      });
    }
    switch (call) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204, body: '' });
      case 'GET /auth/me':
        return stubs.user ? route.fulfill({ json: stubs.user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({ json: STUDIO });
      case 'GET /classes':
      case 'GET /me/booking-items': {
        const content =
          path === '/classes'
            ? []
            : [
                ...Array.from({ length: stubs.bookings }, () => ({
                  kind: 'BOOKING',
                  booking: { status: 'CONFIRMED' },
                })),
                ...Array.from({ length: stubs.places }, () => ({
                  kind: 'WAITLIST_ENTRY',
                  waitlistEntry: { status: 'WAITING' },
                })),
              ];
        return route.fulfill({
          json: { content, page: { number: 0, size: 100, totalElements: content.length, totalPages: 1 } },
        });
      }
      case 'GET /me/profile':
        return stubs.read(route);
      case 'PUT /me/profile':
        return stubs.save(route);
      case 'GET /me/data-export':
        return stubs.download(route);
      case 'POST /me/closure':
        return stubs.close(route);
      case 'POST /me/email-change':
        return stubs.email(route);
      case 'POST /auth/password-change':
        return stubs.password(route);
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
