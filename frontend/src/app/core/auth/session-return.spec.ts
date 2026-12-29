import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { AuthStore } from './auth-store';
import { ClosureResult } from './closure-result';
import { watchSessionOnReturn } from './session-return';

const customer = { id: 'c1', email: 'ana@example.com', name: 'Ana Ruiz', role: 'CUSTOMER', status: 'ACTIVE' };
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
    expect(auth.user()?.name).toBe('Ana Ruiz');
    await comeBack({ ...customer, name: 'Ana Ruiz-Ortiz' });
    expect(auth.user()?.name).toBe('Ana Ruiz-Ortiz');
  });

  it('leaves a signed-in page when the session ended elsewhere, keeping the way back', async () => {
    await comeBack(customer);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/my/bookings');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const closeAll = vi.spyOn(TestBed.inject(MatDialog), 'closeAll');
    await comeBack({ type: 'about:blank', title: 'x', status: 401 }, 401);
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/my/bookings' } });
    await vi.waitFor(() => expect(closeAll).toHaveBeenCalled()); // a dialog outlives its page (S8)
  });

  it('leaves the leaving to whoever has already said that the account may be closed', async () => {
    await comeBack(customer);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/my/account');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    auth.whenSessionEnds(() => TestBed.inject(ClosureResult).set('unsure'));
    await comeBack({ type: 'about:blank', title: 'x', status: 401 }, 401);
    expect(navigate).not.toHaveBeenCalled();
  });

  describe('when another person has signed in in the meantime (R2)', () => {
    const staff = { id: 's1', email: 'olu@example.com', name: 'Olu Adeyemi', role: 'ADMIN', status: 'ACTIVE' };

    async function openPage(url: string, person: object) {
      await comeBack(person);
      const router = TestBed.inject(Router);
      vi.spyOn(router, 'url', 'get').mockReturnValue(url);
      return vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    }

    it.each([
      ['a customer after an admin', '/office/staff', staff, customer, '/my/bookings'],
      ['another customer', '/my/bookings', customer, { ...customer, id: 'c2' }, '/my/bookings'],
      ['the same person with another role', '/office/staff', staff, { ...staff, role: 'TEACHER' }, '/office/classes'],
    ])('takes the page away and opens the new person’s own: %s', async (_case, url, before, after, home) => {
      const navigate = await openPage(url, before);
      const discard = vi.fn();
      TestBed.inject(UnsavedWork).register({ unsavedChanges: () => 'what you’ve entered', discard });
      const closeAll = vi.spyOn(TestBed.inject(MatDialog), 'closeAll');
      await comeBack(after);
      // By way of the start page: the new home may have the address that is open, and that would change nothing.
      expect(navigate.mock.calls).toEqual([['/', { skipLocationChange: true }], [home]]);
      expect(discard).toHaveBeenCalled();
      await vi.waitFor(() => expect(closeAll).toHaveBeenCalled()); // a dialog outlives its page (S3)
    });

    it('leaves a page alone while the person is the same', async () => {
      const navigate = await openPage('/office/staff', staff);
      await comeBack({ ...staff });
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it('stays on a public page', async () => {
    await comeBack(customer);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    await comeBack({ type: 'about:blank', title: 'x', status: 401 }, 401);
    expect(navigate).not.toHaveBeenCalled();
  });
});
