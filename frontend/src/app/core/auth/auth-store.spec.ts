import { HttpClient, HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { ActionsUnderWay } from './actions-under-way';
import { AuthStore, SignOutUnconfirmed } from './auth-store';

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

  async function loseAnswer(url: string) {
    await new Promise((resolve) => setTimeout(resolve));
    backend.expectOne(path(url)).error(new ProgressEvent('error')); // status 0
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
    expect(store.homeUrl()).toBe('/office/classes');
  });

  it('treats a teacher as staff and a customer as not staff', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', { ...admin, role: 'CUSTOMER' });
    await init;
    expect(store.isStaff()).toBe(false);
    // SCR-04: a customer's home is their bookings.
    expect(store.homeUrl()).toBe('/my/bookings');
  });

  it('drops a re-read that arrives after this tab signed out', async () => {
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', admin);
    await init;
    const late = store.refresh();
    await new Promise((resolve) => setTimeout(resolve));
    const read = backend.expectOne(path('/api/v1/auth/me'));
    store.clear();
    read.flush(admin);
    await late;
    expect(store.isAuthenticated()).toBe(false);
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

  it('is signed in even when the token refresh after sign-in fails (N-4)', async () => {
    const signIn = store.signIn({ email: 'owner@example.com', password: 'secret-password' });
    await respond('/api/v1/auth/login', admin);
    await respond('/api/v1/auth/csrf', { type: 'about:blank', title: 'Error', status: 503 }, 503);
    await expect(signIn).resolves.toBeUndefined();
    expect(store.isAuthenticated()).toBe(true);
  });

  describe('a sign-in with no usable answer (503 busy, a lost answer)', () => {
    const busy = { type: 'https://example.test/problems/busy', title: 'Busy', status: 503 };

    function attempt() {
      return store.signIn({ email: ' Owner@Example.com ', password: 'secret-password' }).then(
        () => 'signed in',
        (error: { status: number }) => error.status,
      );
    }

    it('reads the session back and fails, having sent the sign-in once', async () => {
      const done = attempt();
      await respond('/api/v1/auth/login', busy, 503);
      await respond('/api/v1/auth/me', { type: 'about:blank', title: 'No', status: 401 }, 401);
      expect(await done).toBe(503);
      expect(store.isAuthenticated()).toBe(false);
    });

    it.each(['busy', 'lost'])('is signed in when the session is open for that address (answer: %s)', async (answer) => {
      const done = attempt();
      if (answer === 'lost') await loseAnswer('/api/v1/auth/login');
      else await respond('/api/v1/auth/login', busy, 503);
      await respond('/api/v1/auth/me', admin);
      await respond('/api/v1/auth/csrf', null, 204);
      expect(await done).toBe('signed in');
      expect(store.user()?.id).toBe('u1');
    });

    it('does not take another person’s open session for it', async () => {
      const done = attempt();
      await respond('/api/v1/auth/login', busy, 503);
      await respond('/api/v1/auth/me', { ...admin, email: 'mira@example.com' });
      expect(await done).toBe(503);
      expect(store.isAuthenticated()).toBe(false);
    });
  });

  async function signedIn() {
    const signIn = store.signIn({ email: 'owner@example.com', password: 'secret-password' });
    await respond('/api/v1/auth/login', admin);
    await respond('/api/v1/auth/csrf', null, 204);
    await signIn;
  }

  async function signOutAnswered(status: number, session: 'open' | 'over' = 'open') {
    const outcome = store.signOut().then(
      () => 'signed out',
      () => 'failed',
    );
    await respond('/api/v1/auth/logout', { type: 'about:blank', title: 'Error', status }, status);
    await respond('/api/v1/auth/csrf', null, 204); // refreshed either way, so that a retry has a current token
    if (status >= 500) {
      if (session === 'open') await respond('/api/v1/auth/me', admin);
      else await respond('/api/v1/auth/me', { type: 'about:blank', title: 'No', status: 401 }, 401);
      if (session === 'over') await respond('/api/v1/auth/csrf', null, 204);
    }
    return outcome;
  }

  it.each([500, 403, 429])('stays signed in and reports the failure when sign-out answers %i', async (status) => {
    await signedIn();
    expect(await signOutAnswered(status)).toBe('failed');
    expect(store.isAuthenticated()).toBe(true);
  });

  // E-02: the server ended the session, but its answer was lost or replaced by an error on the way.
  it('is signed out when the session turns out to be over after a sign-out without a usable answer', async () => {
    await signedIn();
    expect(await signOutAnswered(502, 'over')).toBe('signed out');
    expect(store.isAuthenticated()).toBe(false);
  });

  it('does not claim to know when the read after a lost sign-out fails too (S4)', async () => {
    await signedIn();
    const outcome = store.signOut().catch((error: unknown) => error);
    await respond('/api/v1/auth/logout', { type: 'about:blank', title: 'Error', status: 502 }, 502);
    await respond('/api/v1/auth/csrf', null, 204);
    await respond('/api/v1/auth/me', { type: 'about:blank', title: 'Error', status: 502 }, 502);
    expect(await outcome).toBeInstanceOf(SignOutUnconfirmed);
    expect(store.isAuthenticated()).toBe(true);
  });

  it('treats 401 on sign-out as already signed out', async () => {
    await signedIn();
    expect(await signOutAnswered(401)).toBe('signed out');
    expect(store.isAuthenticated()).toBe(false);
  });

  it.each([
    [503, 'error'],
    [0, 'offline'],
  ] as const)('does not call a %i on the session check "signed out" (F-12)', async (status, outage) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const init = store.init();
    await respond('/api/v1/auth/csrf', null, 204);
    await new Promise((resolve) => setTimeout(resolve));
    const request = backend.expectOne(path('/api/v1/auth/me'));
    if (status === 0) request.error(new ProgressEvent('error'));
    else request.flush(null, { status, statusText: 'x' });
    await init;
    expect(store.outage()).toBe(outage);
  });

  it('refreshes who is signed in (F-05)', async () => {
    await signedIn();
    const refresh = store.refresh();
    await respond('/api/v1/auth/me', { ...admin, role: 'TEACHER' });
    await refresh;
    expect(store.hasRole('TEACHER')).toBe(true);
  });

  it('remembers that the session ended during an action, until somebody signs in (SCR-17)', async () => {
    const actions = TestBed.inject(ActionsUnderWay);
    const signIn = async () => {
      const read = store.refresh();
      await respond('/api/v1/auth/me', admin);
      await read;
    };
    await signIn();
    let release: () => void = () => undefined;
    const action = actions.during(() => new Promise<void>((resolve) => (release = resolve)));
    store.clear();
    store.clear(); // a second sign of the same end changes nothing
    expect(store.endedDuringAction()).toBe(true);
    release();
    await action;
    expect(store.endedDuringAction()).toBe(true);
    await signIn();
    expect(store.endedDuringAction()).toBe(false);
    store.clear();
    expect(store.endedDuringAction()).toBe(false);
  });
});
