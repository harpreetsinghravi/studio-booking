import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
} from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { csrfInterceptor } from './csrf-interceptor';

const CSRF = '/api/v1/auth/csrf';
const LOGIN = '/api/v1/auth/login';
const problem = (slug: string) => ({ type: `https://example.test/problems/${slug}`, title: 'x', status: 403 });
const refuse = (request: TestRequest, slug = 'csrf-token') =>
  request.flush(problem(slug), { status: 403, statusText: 'Forbidden' });

describe('csrfInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  const clearCookie = () => (document.cookie = 'XSRF-TOKEN=; Path=/; Max-Age=0');
  const setCookie = (value: string) => (document.cookie = `XSRF-TOKEN=${value}; Path=/`);
  const issue = (value: string) => {
    const csrf = backend.expectOne(CSRF);
    setCookie(value);
    csrf.flush(null);
  };
  const header = (request: TestRequest) => request.request.headers.get('X-XSRF-TOKEN');

  beforeEach(() => {
    clearCookie();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([csrfInterceptor]), withNoXsrfProtection()),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    clearCookie();
  });

  it('holds other calls back until the one token request has answered', () => {
    http.get(CSRF).subscribe();
    http.get('/api/v1/studio').subscribe();
    http.get('/api/v1/auth/me').subscribe();
    const csrf = backend.expectOne(CSRF); // one only
    backend.expectNone('/api/v1/studio');
    setCookie('first');
    csrf.flush(null);
    backend.expectOne('/api/v1/studio').flush(null);
    backend.expectOne('/api/v1/auth/me').flush(null);
  });

  it('fetches a token before a state-changing call when the cookie is missing', async () => {
    const done = firstValueFrom(http.post('/api/v1/auth/logout', null));
    issue('fresh');
    const logout = backend.expectOne('/api/v1/auth/logout');
    expect(header(logout)).toBe('fresh');
    logout.flush(null);
    await done;
  });

  it('still makes the call when no token can be had, so that it reports the problem', async () => {
    const done = firstValueFrom(http.post('/api/v1/auth/logout', null));
    backend.expectOne(CSRF).flush(null, { status: 503, statusText: 'x' });
    backend.expectOne('/api/v1/auth/logout').flush(null);
    await done;
  });

  it('sends a password change with the token its caller read, once, whatever the cookie holds by then', async () => {
    setCookie('later');
    const done = firstValueFrom(
      http.post('/api/v1/auth/password-change', {}, { headers: { 'X-XSRF-TOKEN': 'read-before' } }),
    ).catch((error: unknown) => error);
    const change = backend.expectOne('/api/v1/auth/password-change');
    expect(header(change)).toBe('read-before');
    refuse(change);
    expect(await done).toBeInstanceOf(HttpErrorResponse);
    backend.expectNone(CSRF);
    // Somebody else's newer cookie is left alone.
    expect(document.cookie).toContain('XSRF-TOKEN=later');
  });

  it('drops the refused token of a password change, so that the next press fetches one', async () => {
    setCookie('stale');
    const done = firstValueFrom(
      http.post('/api/v1/auth/password-change', {}, { headers: { 'X-XSRF-TOKEN': 'stale' } }),
    ).catch((error: unknown) => error);
    refuse(backend.expectOne('/api/v1/auth/password-change'));
    await done;
    expect(document.cookie).not.toContain('stale');
  });

  it('sends the value the cookie has now, whatever header the call came with', () => {
    setCookie('now');
    http.post(LOGIN, {}, { headers: { 'X-XSRF-TOKEN': 'older' } }).subscribe();
    const login = backend.expectOne(LOGIN);
    expect(header(login)).toBe('now');
    login.flush(null);
  });

  it('adds no request for reads, or when the cookie is there', () => {
    setCookie('have-one');
    http.get('/api/v1/studio').subscribe();
    backend.expectOne('/api/v1/studio').flush(null);
    http.post('/api/v1/auth/logout', null).subscribe();
    backend.expectOne('/api/v1/auth/logout').flush(null);
  });

  it.each(['get', 'post'] as const)('replaces a cookie that cannot be decoded, before a %s', (method) => {
    setCookie('100%');
    http.request(method, '/api/v1/auth/me').subscribe();
    const csrf = backend.expectOne(CSRF);
    expect(document.cookie).not.toContain('XSRF-TOKEN');
    setCookie('fresh');
    csrf.flush(null);
    const call = backend.expectOne('/api/v1/auth/me');
    expect(header(call)).toBe(method === 'post' ? 'fresh' : null);
    call.flush(null);
  });

  it('refreshes the token and sends a refused change once more', async () => {
    setCookie('stale');
    const done = firstValueFrom(http.post(LOGIN, { email: 'a' }));
    refuse(backend.expectOne(LOGIN));
    issue('fresh');
    const again = backend.expectOne(LOGIN);
    expect(header(again)).toBe('fresh');
    expect(again.request.body).toEqual({ email: 'a' });
    again.flush({ ok: true });
    await expect(done).resolves.toEqual({ ok: true });
  });

  it('reports a second refusal and sends nothing further', async () => {
    setCookie('stale');
    const done = firstValueFrom(http.post(LOGIN, {}));
    refuse(backend.expectOne(LOGIN));
    issue('fresh');
    refuse(backend.expectOne(LOGIN));
    await expect(done).rejects.toMatchObject({ status: 403 });
    // backend.verify() (afterEach) shows there is no third attempt and no second token request.
  });

  it('reports the refusal when no new token can be had', async () => {
    setCookie('stale');
    const done = firstValueFrom(http.post(LOGIN, {}));
    refuse(backend.expectOne(LOGIN));
    backend.expectOne(CSRF).flush(null, { status: 503, statusText: 'x' });
    await expect(done).rejects.toMatchObject({ status: 403 });
  });

  it('does not replace a token that another call has renewed meanwhile', () => {
    setCookie('stale');
    http.post(LOGIN, {}).subscribe();
    const first = backend.expectOne(LOGIN);
    setCookie('renewed');
    refuse(first);
    const again = backend.expectOne(LOGIN);
    expect(header(again)).toBe('renewed');
    again.flush(null);
  });

  it.each([
    ['forbidden', 403],
    ['rate-limited', 429],
    ['unavailable', 503],
  ])('does not send again after %s (%i)', async (slug, status) => {
    setCookie('good');
    const done = firstValueFrom(http.post(LOGIN, {}));
    backend.expectOne(LOGIN).flush({ ...problem(slug), status }, { status, statusText: 'x' });
    await expect(done).rejects.toBeInstanceOf(HttpErrorResponse);
  });

  // ADR-009: a switch of account during the resend must still name the person the page was showing.
  it('sends the refused change again with the account it named', async () => {
    setCookie('old');
    const done = firstValueFrom(http.post('/api/v1/me/bookings', {}, { headers: { 'X-Account-Id': 'u1' } }));
    refuse(backend.expectOne('/api/v1/me/bookings'));
    issue('new');
    const again = backend.expectOne('/api/v1/me/bookings');
    expect(again.request.headers.get('X-Account-Id')).toBe('u1');
    again.flush(null);
    await done;
  });
});
