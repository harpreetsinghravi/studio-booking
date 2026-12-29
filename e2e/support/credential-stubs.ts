import type { Page, Route } from '@playwright/test';
import { STUDIO, problem } from './booking-stubs';

/** Fixed answers for the email-change link (SCR-05) and the staff profile (SCR-16). */
export const TOKEN = 'e'.repeat(43);
export const CONFIRM_PATH = `/confirm-email#token=${TOKEN}`;
export const PROFILE_PATH = '/office/profile';

export const MIRA = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
export const OLU = { id: 's2', name: 'Olu Adeyemi', email: 'olu@example.com', role: 'ADMIN', status: 'ACTIVE' };

export interface LinkStubs {
  /** Who `/auth/me` names; null for no session. */
  user: Record<string, string> | null;
  check: (route: Route) => Promise<unknown>;
  confirm: (route: Route) => Promise<unknown>;
  password: (route: Route) => Promise<unknown>;
  /** Every POST, with the address it was sent from. */
  sent: { path: string; body: unknown; referer?: string }[];
}

export const linkState = (state: string) => (route: Route) =>
  route.fulfill({ json: state === 'INVALID' ? { state } : { state, purpose: 'CHANGE_EMAIL' } });

export const confirmed = (route: Route) => route.fulfill({ json: { outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' } });

export async function stubLink(page: Page, over: Partial<LinkStubs> = {}): Promise<LinkStubs> {
  const stubs: LinkStubs = {
    user: null,
    check: linkState('VALID'),
    confirm: confirmed,
    password: (route) => route.fulfill({ status: 204, body: '' }),
    sent: [],
    ...over,
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (request.method() === 'POST') {
      const referer = (await request.allHeaders())['referer'];
      stubs.sent.push({ path, body: request.postDataJSON() as unknown, referer });
    }
    switch (`${request.method()} ${path}`) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204, body: '' });
      case 'GET /auth/me':
        return stubs.user ? route.fulfill({ json: stubs.user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({ json: STUDIO });
      case 'GET /staff/classes':
        return route.fulfill({ json: { content: [], page: { number: 0, size: 20, totalElements: 0, totalPages: 0 } } });
      case 'POST /auth/link-checks':
        return stubs.check(route);
      case 'POST /auth/email-confirmations':
        return stubs.confirm(route);
      case 'POST /auth/password-change':
        return stubs.password(route);
      case 'POST /auth/logout':
        stubs.user = null;
        return route.fulfill({ status: 204, body: '' });
      default:
        return problem(route, 404, 'not-found');
    }
  });
  return stubs;
}
