import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';
import { errorInterceptor } from './error-interceptor';

describe('errorInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let router: Router;
  const notifier = { error: vi.fn(), success: vi.fn(), announce: vi.fn() };
  const auth = {
    clear: vi.fn(),
    refresh: vi.fn(() => Promise.resolve()),
    isAuthenticated: vi.fn(() => false),
    isStaff: vi.fn(() => false),
    signedOutHere: vi.fn(() => false),
    noteRefusedWhileSigningOut: vi.fn(),
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])), // before provideHttpClientTesting
        provideHttpClientTesting(),
        { provide: Notifier, useValue: notifier },
        { provide: AuthStore, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    vi.clearAllMocks();
    auth.isAuthenticated.mockReturnValue(false);
    auth.isStaff.mockReturnValue(false);
    auth.signedOutHere.mockReturnValue(false);
  });

  afterEach(() => backend.verify());

  async function fail(url: string, status: number, body: object | null = null) {
    const request = firstValueFrom(http.get(url));
    backend.expectOne(url).flush(body, { status, statusText: 'x' });
    await expect(request).rejects.toMatchObject({ status });
  }

  it('clears the session and redirects to sign-in on 401 when nobody was signed in', async () => {
    await fail('/api/v1/admin/staff-accounts', 401);
    expect(auth.clear).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/sign-in'], { queryParams: { return: '/' } });
  });

  it('shows the signed-out page on 401 when a session had been open', async () => {
    auth.isAuthenticated.mockReturnValue(true);
    await fail('/api/v1/admin/staff-accounts', 401);
    expect(router.navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
  });

  it.each(['/api/v1/auth/link-checks', '/api/v1/auth/email-confirmations'])(
    'forgets an ended session but stays on the page of an emailed link (%s)',
    async (url) => {
      auth.isAuthenticated.mockReturnValue(true);
      await fail(url, 401);
      expect(auth.clear).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    },
  );

  it('leaves a 401 to the sign-out that caused it: nothing cleared, nowhere gone (r1)', async () => {
    auth.isAuthenticated.mockReturnValue(true);
    auth.signedOutHere.mockReturnValue(true);
    await fail('/api/v1/me/booking-items', 401);
    expect(auth.noteRefusedWhileSigningOut).toHaveBeenCalled();
    expect(auth.clear).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does not redirect when the start-up session check returns 401', async () => {
    await fail('/api/v1/auth/me', 401);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows the forbidden page on 403 without changing the URL', async () => {
    auth.isAuthenticated.mockReturnValue(true);
    await fail('/api/v1/admin/staff-accounts', 403, { type: 'x/forbidden', title: 'Forbidden', status: 403 });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/forbidden', { skipLocationChange: true });
  });

  it('keeps staff inside the back office shell on 403', async () => {
    auth.isAuthenticated.mockReturnValue(true);
    auth.isStaff.mockReturnValue(true);
    await fail('/api/v1/admin/staff-accounts', 403, { type: 'x/forbidden', title: 'Forbidden', status: 403 });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/office/forbidden', { skipLocationChange: true });
  });

  it('re-reads the session on 403, and shows signed out if it has ended meanwhile (F-05)', async () => {
    await fail('/api/v1/admin/staff-accounts', 403, { type: 'x/forbidden', title: 'Forbidden', status: 403 });
    expect(auth.refresh).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
  });

  it('leaves a missing CSRF token to the caller', async () => {
    await fail('/api/v1/auth/logout', 403, { type: 'x/csrf-token', title: 'Forbidden', status: 403 });
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('notifies with the support reference when a change fails with 5xx', async () => {
    const request = firstValueFrom(http.post('/api/v1/admin/classes', {}));
    backend
      .expectOne('/api/v1/admin/classes')
      .flush(
        { type: 'about:blank', title: 'Error', status: 500, correlationId: 'abc-123' },
        { status: 500, statusText: 'x' },
      );
    await expect(request).rejects.toMatchObject({ status: 500 });
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining('Reference: abc-123'));
  });

  it('adds no notification to a failed read: the page shows its own error state (D2-N2)', async () => {
    await fail('/api/v1/admin/staff-accounts', 500);
    expect(notifier.error).not.toHaveBeenCalled();
  });

  it('leaves validation errors to the caller', async () => {
    await fail('/api/v1/admin/staff-accounts', 400);
    expect(notifier.error).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ['POST', '/api/v1/auth/password-resets'],
    ['POST', '/api/v1/auth/password-sets'],
    ['POST', '/api/v1/auth/link-checks'],
    ['POST', '/api/v1/admin/staff-accounts'],
    ['PUT', '/api/v1/admin/staff-accounts/a2/role'],
    ['POST', '/api/v1/admin/staff-accounts/a2/deactivate'],
    ['POST', '/api/v1/me/bookings/b1/cancel'],
    ['POST', '/api/v1/staff/bookings/b1/cancel'],
    ['PUT', '/api/v1/staff/bookings/b1/attendance'],
    ['POST', '/api/v1/staff/classes/k1/bookings'],
    ['POST', '/api/v1/staff/classes/k1/waitlist-entries'],
  ])('leaves the message to the caller for %s %s, so there is only one', async (method, url) => {
    const request = firstValueFrom(http.request(method, url, { body: {} }));
    backend.expectOne(url).flush(null, { status: 503, statusText: 'x' });
    await expect(request).rejects.toMatchObject({ status: 503 });
    expect(notifier.error).not.toHaveBeenCalled();
  });

  it.each([
    ['PUT', '/api/v1/staff/classes/k1'],
    ['DELETE', '/api/v1/staff/classes/k1'],
  ])('leaves a failed %s of a class to its page', async (method, url) => {
    const request = firstValueFrom(http.request(method, url));
    backend.expectOne(url).flush(null, { status: 503, statusText: 'x' });
    await expect(request).rejects.toMatchObject({ status: 503 });
    expect(notifier.error).not.toHaveBeenCalled();
  });
});
