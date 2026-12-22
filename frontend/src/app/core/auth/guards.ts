import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import type { Role } from '../../api/types.gen';
import { AuthStore } from './auth-store';

/** Signed-in users only (AC-02.6). UX only: the API enforces access. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthStore).isAuthenticated() ||
  inject(Router).createUrlTree(['/sign-in'], { queryParams: { return: state.url } });

/** Back-office area: teachers and admins. A customer is refused with the 403 page (AC-02.5). */
export const staffGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.isStaff() || inject(Router).createUrlTree(['/forbidden']);
};

/** Sign-in is for signed-out users; a signed-in user goes to their home (navigation.md §3). */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return !auth.isAuthenticated() || inject(Router).parseUrl(auth.homeUrl());
};

/** `/` sends staff to the back office and everyone else to sign in (no public schedule until slice 1). */
export const homeGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return inject(Router).parseUrl(auth.isAuthenticated() ? auth.homeUrl() : '/sign-in');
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

/** Only same-site relative paths are allowed as post-sign-in destinations (open-redirect safety, SCR-04). */
export function safeReturnUrl(url: string | undefined | null, fallback = '/'): string {
  const ok =
    typeof url === 'string' &&
    url.startsWith('/') &&
    !url.startsWith('//') &&
    !url.includes('\\') &&
    !/^\/(sign-in|set-password|forgot-password)(?:[/?#]|$)/.test(url);
  return ok ? url : fallback;
}
