import { request as playwrightRequest, expect, type APIRequestContext } from '@playwright/test';
import { linkIn, newestMailTo } from './mailpit';

export const ADMIN_STATE = '.auth/admin.json';
/** 24 characters, not on the blocklist. Used for every staff account the tests activate. */
export const TEST_PASSWORD = 'terracotta glaze kiln 22';

/** Unique per run and per call, so parallel tests and repeat runs never collide on an email address. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`;
}

/** POST with the CSRF header for a context that holds the XSRF cookie. */
export async function post(api: APIRequestContext, path: string, data: object, expected?: number) {
  await api.get('/api/v1/auth/csrf');
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
  const response = await api.post(`/api/v1${path}`, { headers: { 'X-XSRF-TOKEN': xsrf }, data });
  if (expected !== undefined) expect(response.status(), await response.text()).toBe(expected);
  return response;
}

/** A context signed in as the first admin (storage state written by the setup project). */
export function adminApi(baseURL: string) {
  return playwrightRequest.newContext({ baseURL, storageState: ADMIN_STATE });
}

/** A fresh context signed in through the API. */
export async function signedInApi(baseURL: string, email: string, password: string) {
  const api = await playwrightRequest.newContext({ baseURL });
  await post(api, '/auth/login', { email, password }, 200);
  return api;
}

export interface Staff {
  id: string;
  name: string;
  email: string;
}

/** Letters only, unique per call: for names that must identify one row in the shared staff list. */
export function uniqueName(first: string): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const suffix = Array.from({ length: 6 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  // "Aaron" first, so the row is on page 1 of the name-sorted list however many accounts exist.
  return `Aaron ${first}${suffix}`;
}

/** Changes a role through the admin API, as another admin session would (a newer version of the account). */
export async function changeRole(baseURL: string, id: string, role: 'TEACHER' | 'ADMIN'): Promise<void> {
  const api = await adminApi(baseURL);
  try {
    const current = await api.get(`/api/v1/admin/staff-accounts/${id}`);
    expect(current.status()).toBe(200);
    await api.get('/api/v1/auth/csrf');
    const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
    const response = await api.put(`/api/v1/admin/staff-accounts/${id}/role`, {
      headers: { 'X-XSRF-TOKEN': xsrf, 'If-Match': current.headers()['etag'] ?? '' },
      data: { role },
    });
    expect(response.status(), await response.text()).toBe(200);
  } finally {
    await api.dispose();
  }
}

/** Invites a staff member through the admin API; the invitation email is sent by the outbox. */
export async function inviteStaff(
  baseURL: string,
  details: { name: string; role?: 'TEACHER' | 'ADMIN'; email?: string },
): Promise<Staff> {
  const api = await adminApi(baseURL);
  try {
    const email = details.email ?? uniqueEmail(details.name.toLowerCase().replace(/[^a-z]+/g, '-'));
    const response = await post(
      api,
      '/admin/staff-accounts',
      { name: details.name, email, role: details.role ?? 'TEACHER' },
      201,
    );
    const body = (await response.json()) as { id: string };
    return { id: body.id, name: details.name, email };
  } finally {
    await api.dispose();
  }
}

/** Invites a staff member and completes the set-password step through the API. Returns an Active account. */
export async function activeStaff(
  baseURL: string,
  name: string,
  role: 'TEACHER' | 'ADMIN' = 'TEACHER',
): Promise<Staff> {
  const staff = await inviteStaff(baseURL, { name, role });
  const { token } = linkIn(await newestMailTo(staff.email));
  const anonymous = await playwrightRequest.newContext({ baseURL });
  try {
    await post(anonymous, '/auth/password-sets', { token, newPassword: TEST_PASSWORD }, 204);
  } finally {
    await anonymous.dispose();
  }
  return staff;
}
