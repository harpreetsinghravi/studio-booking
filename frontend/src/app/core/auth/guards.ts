import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import type { Role } from '../../api/types.gen';
import { AuthStore } from './auth-store';

/** Signed-in users only. UX only: the API enforces access. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthStore).isAuthenticated() ||
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

/** Sign-in page is for signed-out users. */
export const guestGuard: CanActivateFn = () =>
  !inject(AuthStore).isAuthenticated() || inject(Router).createUrlTree(['/home']);

/**
 * Lazy feature areas restricted to a role. UX only: the API enforces access.
 * canMatch runs before the parent's authGuard, so signed-out users are sent to sign in (with the URL they
 * asked for), not to "Access denied".
 */
export function roleGuard(role: Role): CanMatchFn {
  return () => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    if (auth.hasRole(role)) return true;
    if (!auth.isAuthenticated()) {
      const attempted = router.currentNavigation()?.extractedUrl;
      const returnUrl = attempted ? router.serializeUrl(attempted) : undefined;
      return router.createUrlTree(['/login'], { queryParams: { returnUrl } });
    }
    return router.createUrlTree(['/forbidden']);
  };
}

/** Only same-app paths are allowed as post-login destinations (prevents open redirects). */
export function safeReturnUrl(url: string | undefined): string {
  return url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/login') ? url : '/home';
}
