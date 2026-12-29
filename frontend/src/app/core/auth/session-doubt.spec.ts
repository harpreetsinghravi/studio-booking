import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Component } from '@angular/core';
import { client } from '../../api/client.gen';
import { CLOSURE_CHANGE, LostAnswers, PASSWORD_CHANGE } from '../http/lost-answers';
import { AuthStore } from './auth-store';
import { ClosureResult } from './closure-result';
import { watchClosureDoubt } from './leave-closed-account';
import { closureDoubtGuard, safeReturnUrl } from './guards';

@Component({ template: '' })
class Empty {}

/** OI-Q15: what a session's end may have been the doing of is known where the session is, for every page. */
describe('a session that ends with a change of one’s own in doubt', () => {
  let auth: AuthStore;

  async function signedIn() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'account-closed', component: Empty },
          { path: 'elsewhere', component: Empty },
          { path: 'signed-out', component: Empty, canActivate: [closureDoubtGuard] },
          { path: 'sign-in', component: Empty, canActivate: [closureDoubtGuard] },
        ]),
      ],
    });
    auth = TestBed.inject(AuthStore);
    const backend = TestBed.inject(HttpTestingController);
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    const read = auth.refresh();
    (await vi.waitFor(() => backend.expectOne((request) => request.url.endsWith('/auth/me')))).flush({
      id: 'u1',
      name: 'Ana',
      email: 'a@example.com',
      role: 'CUSTOMER',
      status: 'ACTIVE',
    });
    await read;
  }

  it.each([
    [CLOSURE_CHANGE, true, false],
    [PASSWORD_CHANGE, false, true],
  ])('with a %s in doubt', async (change, closure, password) => {
    await signedIn();
    TestBed.inject(LostAnswers).set('u1', change, true);
    auth.clear();
    expect(auth.closureDoubted()).toBe(closure);
    expect(auth.passwordDoubted()).toBe(password);
    expect(TestBed.inject(ClosureResult).outcome()).toBe(closure ? 'unsure' : null);
  });

  it('nothing in doubt, or somebody else’s doubt: just the end', async () => {
    await signedIn();
    TestBed.inject(LostAnswers).set('u2', CLOSURE_CHANGE, true);
    auth.clear();
    expect(auth.closureDoubted()).toBe(false);
    expect(TestBed.inject(ClosureResult).outcome()).toBeNull();
  });

  it('whatever leads to the signed-out or sign-in page goes to the not-sure page, whose own way on works', async () => {
    await signedIn();
    const router = TestBed.inject(Router);
    TestBed.inject(ClosureResult).set('unsure');
    await router.navigateByUrl('/signed-out');
    expect(router.url).toBe('/account-closed');
    await router.navigateByUrl('/sign-in');
    expect(router.url).toBe('/sign-in');
  });

  it('takes the person to the not-sure page from whatever page is open (OI-Q15)', async () => {
    await signedIn();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/elsewhere');
    TestBed.runInInjectionContext(() => watchClosureDoubt());
    TestBed.tick();
    expect(router.url).toBe('/elsewhere');
    TestBed.inject(LostAnswers).set('u1', CLOSURE_CHANGE, true);
    auth.clear();
    TestBed.tick();
    await vi.waitFor(() => expect(router.url).toBe('/account-closed'));
    TestBed.inject(HttpTestingController)
      .match((request) => request.url.endsWith('/auth/csrf'))
      .forEach((request) => request.flush(null));
  });

  it('does not return to the page of an emailed link', () => {
    expect(safeReturnUrl('/confirm-email#token=abc', '/')).toBe('/');
  });
});
