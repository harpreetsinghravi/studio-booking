import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthStore } from './auth-store';
import { authGuard, guestGuard, homeGuard, roleGuard, safeReturnUrl, staffGuard } from './guards';

describe('safeReturnUrl', () => {
  it.each([
    [undefined, '/'],
    ['/office/staff?page=2', '/office/staff?page=2'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/sign-in', '/'],
    ['/sign-in?return=/office', '/'],
    ['/set-password#token=abc', '/'],
    ['/office/sign-in', '/office/sign-in'],
  ])('maps %s to %s', (input, expected) => {
    expect(safeReturnUrl(input)).toBe(expected);
  });

  it('uses the given fallback', () => {
    expect(safeReturnUrl('//x', '/office')).toBe('/office');
  });
});

describe('guards', () => {
  let auth: {
    isAuthenticated: () => boolean;
    isStaff: () => boolean;
    homeUrl: () => string;
    hasRole: (role: string) => boolean;
  };
  const run = (fn: () => unknown) => TestBed.runInInjectionContext(fn);
  const url = (tree: unknown) => TestBed.inject(Router).serializeUrl(tree as UrlTree);

  beforeEach(() => {
    auth = { isAuthenticated: () => false, isStaff: () => false, homeUrl: () => '/', hasRole: () => false };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthStore, useValue: auth }] });
  });

  it('sends signed-out users to sign in, keeping the return path (AC-02.6)', () => {
    const result = run(() => authGuard({} as ActivatedRouteSnapshot, { url: '/office/staff' } as RouterStateSnapshot));
    expect(url(result)).toBe('/sign-in?return=%2Foffice%2Fstaff');
  });

  it('lets signed-in users through', () => {
    auth.isAuthenticated = () => true;
    expect(run(() => authGuard({} as ActivatedRouteSnapshot, { url: '/' } as RouterStateSnapshot))).toBe(true);
  });

  it('refuses a customer the back office with the 403 page (AC-02.5)', () => {
    auth.isAuthenticated = () => true;
    expect(url(run(() => staffGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)))).toBe('/forbidden');
  });

  it('lets staff into the back office', () => {
    auth.isStaff = () => true;
    expect(run(() => staffGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot))).toBe(true);
  });

  it('sends a signed-in user away from sign-in to their home', () => {
    auth.isAuthenticated = () => true;
    auth.homeUrl = () => '/office';
    expect(url(run(() => guestGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)))).toBe('/office');
  });

  it('lets a signed-out visitor see sign-in', () => {
    expect(run(() => guestGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot))).toBe(true);
  });

  it('sends the root to sign-in, or to the back office for staff', () => {
    expect(url(run(() => homeGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)))).toBe('/sign-in');
    auth.isAuthenticated = () => true;
    auth.homeUrl = () => '/office';
    expect(url(run(() => homeGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)))).toBe('/office');
  });

  it('sends signed-out users to sign in instead of the forbidden page', () => {
    const result = run(() => roleGuard('ADMIN')({} as never, [], {} as never));
    expect(url(result)).toBe('/sign-in');
  });

  it('sends a teacher on an admin page to the back-office 403 page (AC-03.6)', () => {
    auth.isAuthenticated = () => true;
    auth.isStaff = () => true;
    expect(url(run(() => roleGuard('ADMIN')({} as never, [], {} as never)))).toBe('/office/forbidden');
  });

  it('lets an admin through an admin route', () => {
    auth.hasRole = (role) => role === 'ADMIN';
    expect(run(() => roleGuard('ADMIN')({} as never, [], {} as never))).toBe(true);
  });
});
