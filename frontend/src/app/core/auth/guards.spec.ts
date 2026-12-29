import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthStore } from './auth-store';
import { authGuard, customerGuard, guestGuard, roleGuard, safeReturnUrl, staffGuard, sessionReadGuard } from './guards';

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

  // The open-redirect cases of US-17: only a path of this app comes back.
  it.each([
    'https://evil.example/',
    'javascript:alert(1)',
    '//evil.example/classes/1',
    '/\\evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    'classes/1',
    '/sign-up',
    '/signed-out',
  ])('refuses %j as a return path', (value) => expect(safeReturnUrl(value, '/home')).toBe('/home'));

  // Encoded forms: whatever is let through, the router keeps on this site.
  it.each([
    '/%2F%2Fevil.example',
    '/%5Cevil.example',
    '/.//evil.example',
    '/@evil.example',
    '/https://evil.example',
    '/%',
  ])('never leaves this site for %j', async (value) => {
    const target = safeReturnUrl(value, '/home');
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(target).catch(() => undefined);
    expect(new URL(router.url, 'https://studio.example').host).toBe('studio.example');
    expect(target.startsWith('//')).toBe(false);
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

  describe('the back office while nobody can be named (r3)', () => {
    const open = (address: string) =>
      run(() => sessionReadGuard({} as ActivatedRouteSnapshot, { url: address } as RouterStateSnapshot));
    let unread: boolean;
    let readable: boolean;
    const refresh = vi.fn(async () => {
      if (readable) unread = false;
      return readable;
    });

    beforeEach(() => {
      unread = true;
      readable = false;
      refresh.mockClear();
      Object.assign(auth, { identityUnread: () => unread, refresh });
    });

    it('opens the profile without asking', async () => {
      expect(await open('/office/profile')).toBe(true);
      expect(refresh).not.toHaveBeenCalled();
    });

    it.each(['/office/classes/new', '/office/classes/c1', '/office/staff'])(
      'stays on the profile instead of %s while the session can’t be read',
      async (address) => {
        expect(url(await open(address))).toBe('/office/profile');
        expect(refresh).toHaveBeenCalled();
      },
    );

    it('judges the same address afresh once the session is read', async () => {
      readable = true;
      expect(url(await open('/office/classes/new'))).toBe('/office/classes/new');
      expect(await open('/office/classes/new')).toBe(true);
    });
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

  it('has no customer area for staff', () => {
    expect(run(() => customerGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot))).toBe(true);
    auth.isStaff = () => true;
    auth.homeUrl = () => '/office/classes';
    expect(url(run(() => customerGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)))).toBe(
      '/office/classes',
    );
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
