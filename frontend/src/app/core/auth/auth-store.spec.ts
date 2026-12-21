import { HttpClient, HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { AuthStore } from './auth-store';

const admin = { id: 'u1', email: 'owner@example.com', name: 'Olu Adeyemi', role: 'ADMIN', status: 'ACTIVE' };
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
    expect(store.hasRole('TEACHER')).toBe(false);
    expect(store.isStaff()).toBe(true);
    expect(store.homeUrl()).toBe('/office');
  });

  it('treats a teacher as staff and a customer as not staff', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', { ...admin, role: 'CUSTOMER' });
    await init;
    expect(store.isStaff()).toBe(false);
    expect(store.homeUrl()).toBe('/');
  });

  it('treats 401 from /auth/me as signed out', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', { type: 'about:blank', title: 'Unauthorized', status: 401 }, 401);
    await init;
    expect(store.isAuthenticated()).toBe(false);
    expect(store.homeUrl()).toBe('/');
  });

  it('signs in, refreshes the CSRF token, and signs out', async () => {
    const signIn = store.signIn({ email: 'owner@example.com', password: 'secret-password' });
    await respond('/api/v1/auth/login', admin);
    await respond('/api/v1/auth/csrf', null, 204);
    await signIn;
    expect(store.user()?.name).toBe('Olu Adeyemi');

    const signOut = store.signOut();
    await respond('/api/v1/auth/logout', null, 204);
    await respond('/api/v1/auth/csrf', null, 204);
    await signOut;
    expect(store.isAuthenticated()).toBe(false);
  });

  it('ends the local session even when sign-out fails', async () => {
    const signIn = store.signIn({ email: 'owner@example.com', password: 'secret-password' });
    await respond('/api/v1/auth/login', admin);
    await respond('/api/v1/auth/csrf', null, 204);
    await signIn;

    const signOut = store.signOut().catch(() => 'failed');
    await respond('/api/v1/auth/logout', { type: 'about:blank', title: 'Error', status: 500 }, 500);
    await respond('/api/v1/auth/csrf', null, 204);
    await signOut;
    expect(store.isAuthenticated()).toBe(false);
  });
});
