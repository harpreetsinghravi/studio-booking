import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { SetPasswordStore } from './set-password-store';

/** 32 random bytes, base64url: 43 characters. */
const TOKEN = 'k3J9_xQ7vB2mN8pL-4rT6wY1zA5cD0eF3gH7iK9oU2s';

describe('SetPasswordStore', () => {
  let store: SetPasswordStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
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

  it('answers INVALID without a request when there is no token', async () => {
    await store.check(null);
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

  it('does not offer the form for a confirmation link', async () => {
    const check = store.check(TOKEN);
    await respond('/api/v1/auth/link-checks', { state: 'VALID', purpose: 'CONFIRM_EMAIL' });
    await check;
    expect(store.status()).toBe('INVALID');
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

  it('gives a plain failure message otherwise', async () => {
    const save = store.setPassword(TOKEN, 'terracotta glaze kiln 22');
    await respond('/api/v1/auth/password-sets', { type: 'x', title: 'x', status: 500 }, 500);
    expect((await save)?.message).toContain('Nothing was changed');
  });
});
