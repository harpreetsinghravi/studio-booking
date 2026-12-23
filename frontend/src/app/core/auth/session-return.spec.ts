import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { AuthStore } from './auth-store';
import { watchSessionOnReturn } from './session-return';

const customer = { id: 'c1', email: 'ana@example.com', name: 'Ana Ruiz', role: 'CUSTOMER', status: 'UNCONFIRMED' };
const wait = () => new Promise((resolve) => setTimeout(resolve));

describe('the session is re-read when the tab comes back (OI-B2)', () => {
  let backend: HttpTestingController;
  let auth: AuthStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthStore);
    TestBed.runInInjectionContext(watchSessionOnReturn);
  });

  async function comeBack(body: object, status = 200) {
    document.dispatchEvent(new Event('visibilitychange'));
    await wait();
    backend.expectOne('/api/v1/auth/me').flush(body, { status, statusText: 'x' });
    await wait();
  }

  it('shows what another tab changed', async () => {
    await comeBack(customer);
    expect(auth.isUnconfirmed()).toBe(true);
    await comeBack({ ...customer, status: 'ACTIVE' });
    expect(auth.isUnconfirmed()).toBe(false);
  });

  it('leaves a signed-in page when the session ended elsewhere, keeping the way back', async () => {
    await comeBack(customer);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/my/bookings');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    await comeBack({ type: 'about:blank', title: 'x', status: 401 }, 401);
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/my/bookings' } });
  });

  it('stays on a public page', async () => {
    await comeBack(customer);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    await comeBack({ type: 'about:blank', title: 'x', status: 401 }, 401);
    expect(navigate).not.toHaveBeenCalled();
  });
});
