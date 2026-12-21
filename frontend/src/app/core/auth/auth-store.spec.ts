import { HttpClient, HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { AuthStore } from './auth-store';

const admin = { id: 'u1', email: 'admin@example.com', displayName: 'Admin', roles: ['ADMIN' as const] };
const path = (url: string) => (r: HttpRequest<unknown>) => r.url.split('?')[0] === url;

describe('AuthStore', () => {
  let store: AuthStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(AuthStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  async function respond(url: string, body: object | null, status = 200) {
    await new Promise((resolve) => setTimeout(resolve)); // let the previous await chain issue the request
    backend.expectOne(path(url)).flush(body, { status, statusText: 'x' });
  }

  it('restores an existing session at start-up', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', admin);
    await init;
    expect(store.isAuthenticated()).toBe(true);
    expect(store.hasRole('ADMIN')).toBe(true);
    expect(store.hasRole('USER')).toBe(false);
  });

  it('treats 401 from /auth/me as signed out', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', { type: 'about:blank', title: 'Unauthorized', status: 401 }, 401);
    await init;
    expect(store.isAuthenticated()).toBe(false);
  });

  it('signs in, refreshes the CSRF token, and signs out', async () => {
    const signIn = store.signIn({ email: 'admin@example.com', password: 'secret-password' });
    await respond('/api/v1/auth/login', admin);
    await respond('/api/v1/auth/csrf', null, 204);
    await signIn;
    expect(store.user()?.displayName).toBe('Admin');

    const signOut = store.signOut();
    await respond('/api/v1/auth/logout', null, 204);
    await respond('/api/v1/auth/csrf', null, 204);
    await signOut;
    expect(store.isAuthenticated()).toBe(false);
  });
});
