import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import type { Role } from '../../api/types.gen';
import { AuthStore } from './auth-store';
import { ClosureResult } from './closure-result';

/** Signed-in users only (AC-02.6). UX only: the API enforces access. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthStore).isAuthenticated() ||
  inject(Router).createUrlTree(['/sign-in'], { queryParams: { return: state.url } });

/** Back-office area: teachers and admins. A customer is refused with the 403 page (AC-02.5). */
export const staffGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.isStaff() || inject(Router).createUrlTree(['/forbidden']);
};

/** The customer area (`/my/*`): staff have none, and go to the back office. Use after {@link authGuard}. */
export const customerGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return !auth.isStaff() || inject(Router).parseUrl(auth.homeUrl());
};

/** Sign-in and sign-up are for signed-out users; a signed-in user goes to their home (navigation.md §3). */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return !auth.isAuthenticated() || inject(Router).parseUrl(auth.homeUrl());
};

/**
 * Lazy feature areas restricted to a role (e.g. staff accounts: admin only, AC-03.6). UX only: the API enforces access.
 * canMatch runs before the parent's authGuard, so signed-out users are sent to sign in (with the URL they asked
 * for), not to "Access denied".
 */
export function roleGuard(role: Role): CanMatchFn {
  return () => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    if (auth.hasRole(role)) return true;
    if (!auth.isAuthenticated()) {
      const attempted = router.currentNavigation()?.extractedUrl;
      const returnUrl = attempted ? router.serializeUrl(attempted) : undefined;
      return router.createUrlTree(['/sign-in'], { queryParams: { return: returnUrl } });
    }
    return router.createUrlTree([auth.isStaff() ? '/office/forbidden' : '/forbidden']);
  };
}

/** "Your account is closed" is only for the person who has just closed it: anyone else is shown the schedule. */
export const closedAccountGuard: CanActivateFn = () =>
  inject(ClosureResult).outcome() !== null || inject(Router).parseUrl('/');

/**
 * Where a session was found gone with an account closure in doubt (OI-Q15), whatever leads to the signed-out or sign-in
 * page goes to the page that says so instead. Once that page is left, both are reached as ever.
 */
export const closureDoubtGuard: CanActivateFn = () => {
  const router = inject(Router);
  // Its own "Sign in" leads on: `url` is the page still shown while a navigation is judged.
  const elsewhere = inject(ClosureResult).outcome() === 'unsure' && router.url !== '/account-closed';
  return !elsewhere || router.parseUrl('/account-closed');
};

/** Only same-site relative paths are allowed as post-sign-in destinations (open-redirect safety, SCR-04). */
export function safeReturnUrl(url: string | undefined | null, fallback = '/'): string {
  const ok =
    typeof url === 'string' &&
    url.startsWith('/') &&
    !url.startsWith('//') &&
    !url.includes('\\') &&
    // Browsers drop tabs and line breaks from an address, which could turn a path into another host.
    ![...url].some((character) => character.charCodeAt(0) < 32) &&
    !/^\/(sign-in|sign-up|signed-out|account-closed|set-password|forgot-password|confirm-email)(?:[/?#]|$)/.test(url);
  return ok ? url : fallback;
}
