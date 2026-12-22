import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { csrfInterceptor } from './csrf-interceptor';

describe('csrfInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  const clearCookie = () => (document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT');

  beforeEach(() => {
    clearCookie();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([csrfInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    clearCookie();
  });

  it('fetches a token before a state-changing call when the cookie is missing', async () => {
    const done = firstValueFrom(http.post('/api/v1/auth/logout', null));
    const csrf = backend.expectOne('/api/v1/auth/csrf');
    document.cookie = 'XSRF-TOKEN=fresh';
    csrf.flush(null);
    const logout = backend.expectOne('/api/v1/auth/logout');
    expect(logout.request.headers.get('X-XSRF-TOKEN')).toBe('fresh');
    logout.flush(null);
    await done;
  });

  it('still makes the call when no token can be had, so that it reports the problem', async () => {
    const done = firstValueFrom(http.post('/api/v1/auth/logout', null));
    backend.expectOne('/api/v1/auth/csrf').flush(null, { status: 503, statusText: 'x' });
    backend.expectOne('/api/v1/auth/logout').flush(null);
    await done;
  });

  it('adds no request for reads, or when the cookie is there', () => {
    http.get('/api/v1/studio').subscribe();
    backend.expectOne('/api/v1/studio').flush(null);
    document.cookie = 'XSRF-TOKEN=have-one';
    http.post('/api/v1/auth/logout', null).subscribe();
    backend.expectOne('/api/v1/auth/logout').flush(null);
  });
});
