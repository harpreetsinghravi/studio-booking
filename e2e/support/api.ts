import { request as playwrightRequest, expect, type APIRequestContext } from '@playwright/test';
import { linkIn, newestMailTo } from './mailpit';

export const ADMIN_STATE = '.auth/admin.json';
/** 24 characters, not on the blocklist. Used for every staff account the tests activate. */
export const TEST_PASSWORD = 'terracotta glaze kiln 22';

/** Unique per run and per call, so parallel tests and repeat runs never collide on an email address. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`;
}

/**
 * POST with the CSRF header for a context that holds the XSRF cookie. A change under `/me` also names the account it is
 * for, the context's own, as the pages do (ADR-009).
 */
export async function post(api: APIRequestContext, path: string, data: object, expected?: number) {
  await api.get('/api/v1/auth/csrf');
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
  const headers: Record<string, string> = { 'X-XSRF-TOKEN': xsrf };
  if (path.startsWith('/me/')) {
    const me = await api.get('/api/v1/auth/me');
    if (me.ok()) headers['X-Account-Id'] = ((await me.json()) as { id: string }).id;
  }
  const response = await api.post(`/api/v1${path}`, { headers, data });
  if (expected !== undefined) expect(response.status(), await response.text()).toBe(expected);
  return response;
}

/** A context signed in as the first admin (storage state written by the setup project). */
export function adminApi(baseURL: string) {
  return playwrightRequest.newContext({ baseURL, storageState: ADMIN_STATE });
}

/**
 * A context with no session. Said outright: without it a new context takes the `storageState` of the test it is made in,
 * and a test signed in as the admin would sign up, or in, as the admin.
 */
export function anonymousApi(baseURL: string) {
  return playwrightRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
}

/** A fresh context signed in through the API. */
export async function signedInApi(baseURL: string, email: string, password: string) {
  const api = await anonymousApi(baseURL);
  await post(api, '/auth/login', { email, password }, 200);
  return api;
}

export interface Staff {
  id: string;
  name: string;
  email: string;
}

/** Letters only, unique per call: for names that must identify one row in the shared staff list. */
export function uniqueName(first: string, sortsBy = 'Aaron'): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const suffix = Array.from({ length: 6 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  // "Aaron" first, so the row is on page 1 of the name-sorted list. Accounts no test looks for in that list pass
  // another first name, so that they don't push those rows off the page.
  return `${sortsBy} ${first}${suffix}`;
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
  const anonymous = await anonymousApi(baseURL);
  try {
    await post(anonymous, '/auth/password-sets', { token, newPassword: TEST_PASSWORD }, 204);
  } finally {
    await anonymous.dispose();
  }
  return staff;
}

/** A studio wall-clock date `days` from now ("2027-03-14"): tests use classes far enough ahead to stay upcoming. */
export function studioDateIn(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** A date well ahead and different for nearly every test, so tests rarely share a start time. */
export function farDate(): string {
  return studioDateIn(40 + Math.floor(Math.random() * 500));
}

export interface ClassDetails {
  title: string;
  date: string;
  time?: string;
  durationMinutes?: number;
  teacherId?: string;
  capacity?: number;
  priceUsd?: string | null;
  description?: string;
}

/** Creates a class through the staff API as the first admin, who teaches it unless a teacher is named. */
export async function createClass(baseURL: string, details: ClassDetails): Promise<{ id: string; title: string }> {
  const api = await adminApi(baseURL);
  try {
    const me = (await (await api.get('/api/v1/auth/me')).json()) as { id: string };
    const response = await post(
      api,
      '/staff/classes',
      {
        title: details.title,
        description: details.description ?? 'A small bowl from a ball of clay.',
        startLocal: `${details.date}T${details.time ?? '10:00'}`,
        durationMinutes: details.durationMinutes ?? 120,
        teacherId: details.teacherId ?? me.id,
        capacity: details.capacity ?? 6,
        priceUsd: details.priceUsd === undefined ? '35.00' : details.priceUsd,
      },
      201,
    );
    const { id } = (await response.json()) as { id: string };
    return { id, title: details.title };
  } finally {
    await api.dispose();
  }
}

/** Unique per call, readable: class titles are how tests find their own classes on the shared schedule. */
export function uniqueTitle(name: string): string {
  return `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Changes a class through the staff API, as another staff member would (a newer version of the class). */
export async function changeClass(baseURL: string, id: string, changes: Record<string, unknown>): Promise<void> {
  const api = await adminApi(baseURL);
  try {
    const current = await api.get(`/api/v1/staff/classes/${id}`);
    expect(current.status()).toBe(200);
    const item = (await current.json()) as Record<string, unknown>;
    await api.get('/api/v1/auth/csrf');
    const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
    const fields = ['title', 'description', 'startLocal', 'durationMinutes', 'teacherId', 'capacity', 'priceUsd'];
    const response = await api.put(`/api/v1/staff/classes/${id}`, {
      headers: { 'X-XSRF-TOKEN': xsrf, 'If-Match': current.headers()['etag'] ?? '' },
      data: { ...Object.fromEntries(fields.map((field) => [field, item[field] ?? null])), ...changes },
    });
    expect(response.status(), await response.text()).toBe(200);
  } finally {
    await api.dispose();
  }
}
