import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { ApiError } from '../../core/http/api-error';
import { ForgotPasswordStore } from './forgot-password-store';

describe('ForgotPasswordStore', () => {
  let store: ForgotPasswordStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(ForgotPasswordStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  async function answer(status: number, body: object | null, headers?: Record<string, string>) {
    await new Promise((resolve) => setTimeout(resolve));
    const request = backend.expectOne('/api/v1/auth/password-resets');
    request.flush(body, { status, statusText: 'x', headers });
    return request.request;
  }

  it('posts the address in the body', async () => {
    const done = store.requestLink('ana@example.com');
    const request = await answer(202, null);
    await done;
    expect(request.method).toBe('POST');
    expect(request.body).toEqual({ email: 'ana@example.com' });
  });

  it('throws an ApiError with the server’s wait when rate limited', async () => {
    const done = store.requestLink('ana@example.com').catch((e: unknown) => e);
    await answer(429, { type: 'x/rate-limited', title: 'x', status: 429 }, { 'Retry-After': '120' });
    const error = await done;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, retryAfter: 120 });
  });
});
