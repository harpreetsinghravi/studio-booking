import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { LINK_REQUESTED, RESEND_FAILED, RESEND_UNKNOWN, STAFF_SIGNED_IN, SetPasswordStore } from './set-password-store';

/** Shape of a real token: 43 base64url characters. */
const TOKEN = 'a'.repeat(43);

describe('SetPasswordStore', () => {
  let store: SetPasswordStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), SetPasswordStore],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(SetPasswordStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  async function respond(url: string, body: object | null, status = 200) {
    await new Promise((resolve) => setTimeout(resolve));
    const request = backend.expectOne(url);
    request.flush(body, { status, statusText: 'x' });
    return request.request;
  }

  it('says there is no link, not that one is invalid, and sends nothing (OI-H6)', () => {
    store.withoutLink();
    expect(store.status()).toBe('no-link');
  });

  it('drops the answer of a check overtaken by an address without a link', async () => {
    const check = store.check(TOKEN);
    store.withoutLink();
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'SET_PASSWORD', email: 'a@example.com' });
    await check;
    expect(store.status()).toBe('no-link');
    expect(store.email()).toBeNull();
  });

  it('repeats the check of a link itself where the session it was sent with is over', async () => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { type: 'x/session-ended', title: 'x', status: 401 }, 401);
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'SET_PASSWORD', email: 'a@example.com' });
    await check;
    expect(store.status()).toBe('VALID');
  });

  it('answers INVALID without a request when there is no token', async () => {
    await store.check('');
    expect(store.status()).toBe('INVALID');
  });

  it.each([
    ['truncated', TOKEN.slice(0, 42)],
    ['too long', 'a'.repeat(65)],
    ['wrong characters', `${TOKEN.slice(0, 42)}=`],
  ])('answers INVALID without a request for a malformed token (%s)', async (_, token) => {
    await store.check(token);
    expect(store.status()).toBe('INVALID');
  });

  it('posts the token in the body, never in the URL', async () => {
    const check = store.check(TOKEN);
    expect(store.status()).toBe('checking');
    const request = await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'SET_PASSWORD' });
    await check;
    expect(request.body).toEqual({ token: TOKEN });
    expect(request.urlWithParams).not.toContain(TOKEN);
    expect(store.status()).toBe('VALID');
    expect(store.isStaffLink()).toBe(true);
  });

  it.each(['EXPIRED', 'USED', 'SUPERSEDED', 'INVALID'] as const)('shows the %s link state', async (state) => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { state });
    await check;
    expect(store.status()).toBe(state);
  });

  it('takes a sign-up link, and says whom the password is for (AC-16.1)', async () => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'CONFIRM_EMAIL', email: 'eve@example.com' });
    await check;
    expect(store.status()).toBe('VALID');
    expect(store.isSignUpLink()).toBe(true);
    expect(store.email()).toBe('eve@example.com');
  });

  it('does not offer the form for an email-change link', async () => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'CHANGE_EMAIL' });
    await check;
    expect(store.status()).toBe('INVALID');
  });

  it('drops the answer about a link that has been replaced meanwhile', async () => {
    const first = store.check(TOKEN);
    await new Promise((resolve) => setTimeout(resolve));
    const late = backend.expectOne('/api/v1/auth/link-checks');
    const second = store.check('b'.repeat(43));
    await respond('/api/v1/auth/link-checks', { state: 'EXPIRED', purpose: 'CONFIRM_EMAIL' });
    late.flush({ state: 'VALID', purpose: 'RESET_PASSWORD', email: 'ana@example.com' });
    await Promise.all([first, second]);
    expect(store.status()).toBe('EXPIRED');
    expect(store.email()).toBeNull();
  });

  it('reports a failed check as unavailable', async () => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { type: 'x', title: 'x', status: 500 }, 500);
    await check;
    expect(store.status()).toBe('unavailable');
  });

  it('is done after a password is set', async () => {
    const save = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    const request = await respond('/api/v1/auth/password-sets', null, 204);
    expect(await save).toBeNull();
    expect(request.body).toEqual({ token: TOKEN, newPassword: 'terracotta glaze kiln 22' });
    expect(store.status()).toBe('done');
  });

  it('returns field errors for a refused password (AC-03.3)', async () => {
    const save = store.setPassword(TOKEN, 'password1234567');
    await respond(
      '/api/v1/auth/password-sets',
      {
        type: 'https://example.test/problems/validation',
        title: 'Validation',
        status: 400,
        errors: [{ field: 'newPassword', code: 'common-password', message: 'too common' }],
      },
      400,
    );
    expect(await save).toEqual({
      fieldErrors: [{ field: 'newPassword', code: 'common-password', message: 'too common' }],
    });
  });

  it('switches to the link state when the server refuses the link', async () => {
    const save = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    await respond(
      '/api/v1/auth/password-sets',
      { type: 'https://example.test/problems/link-used', title: 'x', status: 422 },
      422,
    );
    expect(await save).toMatchObject({ link: 'USED' });
    expect(store.status()).toBe('USED');
  });

  const lost = async (status: number) => {
    const save = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    await new Promise((resolve) => setTimeout(resolve));
    const request = backend.expectOne('/api/v1/auth/password-sets');
    if (status === 0) request.error(new ProgressEvent('error'));
    else request.flush({ type: 'x', title: 'x', status }, { status, statusText: 'x' });
    return { save };
  };

  it.each([0, 500, 503])('says the password may be saved when the link is now used (%i, R-6)', async (status) => {
    const { save } = await lost(status);
    await respond('/api/v1/auth/link-checks', { state: 'USED', purpose: 'RESET_PASSWORD' });
    expect(await save).toMatchObject({ link: 'maybe-saved' });
    expect(store.status()).toBe('maybe-saved');
  });

  it('says nothing was changed when the link is still unused', async () => {
    const { save } = await lost(500);
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'RESET_PASSWORD' });
    expect((await save)?.message).toContain('Nothing was changed');
  });

  it('says it could not confirm when the link cannot be checked either (R-6)', async () => {
    const { save } = await lost(0);
    await respond('/api/v1/auth/link-checks', { type: 'x', title: 'x', status: 503 }, 503);
    const message = (await save)?.message;
    expect(message).toContain('We couldn’t confirm whether your password was saved.');
    expect(message).not.toContain('Nothing was changed');
  });

  it.each([
    ['could not be checked', { type: 'x', title: 'x', status: 503 }, 503],
    ['still looked unused', { state: 'VALID', purpose: 'RESET_PASSWORD' }, 200],
  ])('reads "used" on a retry as the lost save when the link %s (E-01)', async (_case, body, status) => {
    const { save } = await lost(0);
    await respond('/api/v1/auth/link-checks', body, status);
    await save;
    const again = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    await respond(
      '/api/v1/auth/password-sets',
      { type: 'https://example.test/problems/link-used', title: 'x', status: 422 },
      422,
    );
    expect(await again).toMatchObject({ link: 'maybe-saved' });
    expect(store.status()).toBe('maybe-saved');
  });

  // R1
  it('does not say nothing was changed when a try after a lost answer is refused', async () => {
    const { save } = await lost(0);
    await respond('/api/v1/auth/link-checks', { type: 'x', title: 'x', status: 503 }, 503);
    await save;
    const again = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    await respond('/api/v1/auth/password-sets', { type: 'x', title: 'x', status: 429 }, 429);
    expect((await again)?.message).toContain('We couldn’t confirm whether your password was saved.');
  });

  it('shows the link state when the link expired meanwhile', async () => {
    const { save } = await lost(500);
    await respond('/api/v1/auth/link-checks', { state: 'EXPIRED', purpose: 'RESET_PASSWORD' });
    expect(await save).toMatchObject({ link: 'EXPIRED' });
    expect(store.status()).toBe('EXPIRED');
  });

  it('does not re-check the link after a refusal that says nothing was done', async () => {
    const { save } = await lost(429);
    expect((await save)?.message).toContain('Nothing was changed');
  });

  describe('a new sign-up link (AC-16.2, AC-16.3)', () => {
    async function ask(status: number, body: object | null, headers?: Record<string, string>) {
      const sending = store.sendNewLink(TOKEN);
      await new Promise((resolve) => setTimeout(resolve));
      const request = backend.expectOne('/api/v1/auth/email-confirmations/resend');
      expect(request.request.body).toEqual({ token: TOKEN });
      if (status === 0) request.error(new ProgressEvent('error'));
      else request.flush(body, { status, statusText: 'x', headers });
      return sending;
    }

    it('promises no email: the answer is the same when the hourly limit held it back (S2)', async () => {
      expect(await ask(202, null)).toBe(LINK_REQUESTED);
      expect(LINK_REQUESTED).not.toMatch(/sent/);
    });

    it('says that a member of staff is signed in (S5)', async () => {
      expect(await ask(403, { type: 'x/forbidden', title: 'x', status: 403 })).toBe(STAFF_SIGNED_IN);
      expect(await ask(403, { type: 'x/csrf-token', title: 'x', status: 403 })).toBe(RESEND_FAILED);
    });

    it('gives the server’s wait when the connection has asked too often', async () => {
      const message = await ask(429, { type: 'x/rate-limited', title: 'x', status: 429 }, { 'Retry-After': '120' });
      expect(message).toBe('Too many requests. Try again in 2 minutes.');
    });

    it.each([
      [503, 'x/busy', RESEND_FAILED],
      [500, 'x', RESEND_UNKNOWN],
      [0, 'x', RESEND_UNKNOWN],
    ])('claims nothing it does not know after a %i', async (status, type, message) => {
      expect(await ask(status, { type, title: 'x', status })).toBe(message);
    });
  });
});
