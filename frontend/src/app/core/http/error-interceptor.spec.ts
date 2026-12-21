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
  const auth = { clear: vi.fn() };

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
  });

  afterEach(() => backend.verify());

  async function fail(url: string, status: number, body: object | null = null) {
    const request = firstValueFrom(http.get(url));
    backend.expectOne(url).flush(body, { status, statusText: 'x' });
    await expect(request).rejects.toMatchObject({ status });
  }

  it('clears the session and redirects to sign-in on 401', async () => {
    await fail('/api/v1/users', 401);
    expect(auth.clear).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/' } });
  });

  it('does not redirect when the start-up session check returns 401', async () => {
    await fail('/api/v1/auth/me', 401);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows the forbidden page on 403 without changing the URL', async () => {
    await fail('/api/v1/users', 403);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/forbidden', { skipLocationChange: true });
  });

  it('notifies with the support reference on 5xx', async () => {
    await fail('/api/v1/users', 500, { type: 'about:blank', title: 'Error', status: 500, correlationId: 'abc-123' });
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining('Reference: abc-123'));
  });

  it('leaves validation errors to the caller', async () => {
    await fail('/api/v1/users', 400);
    expect(notifier.error).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
