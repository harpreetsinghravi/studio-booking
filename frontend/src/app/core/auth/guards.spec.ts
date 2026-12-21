import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthStore } from './auth-store';
import { authGuard, roleGuard, safeReturnUrl } from './guards';

describe('safeReturnUrl', () => {
  it.each([
    [undefined, '/home'],
    ['/admin/users?page=2', '/admin/users?page=2'],
    ['//evil.example', '/home'],
    ['https://evil.example', '/home'],
    ['/login', '/home'],
  ])('maps %s to %s', (input, expected) => {
    expect(safeReturnUrl(input)).toBe(expected);
  });
});

describe('guards', () => {
  let auth: { isAuthenticated: () => boolean; hasRole: (role: string) => boolean };

  beforeEach(() => {
    auth = { isAuthenticated: () => false, hasRole: () => false };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthStore, useValue: auth }] });
  });

  it('sends signed-out users to sign in, keeping the return URL', () => {
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    ) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/login?returnUrl=%2Fadmin%2Fusers');
  });

  it('lets signed-in users through', () => {
    auth.isAuthenticated = () => true;
    expect(
      TestBed.runInInjectionContext(() => authGuard({} as ActivatedRouteSnapshot, { url: '/' } as RouterStateSnapshot)),
    ).toBe(true);
  });

  it('sends signed-out users to sign in instead of the forbidden page', () => {
    const result = TestBed.runInInjectionContext(() => roleGuard('ADMIN')({} as never, [], {} as never)) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/login');
  });

  it('sends signed-in users without the role to the forbidden page', () => {
    auth.isAuthenticated = () => true;
    const result = TestBed.runInInjectionContext(() => roleGuard('ADMIN')({} as never, [], {} as never)) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/forbidden');
  });
});
