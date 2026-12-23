import { DOCUMENT, DestroyRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStore } from './auth-store';

/** Pages that only make sense with a session: when it has ended elsewhere, they are left. */
const SIGNED_IN_ONLY = /^\/(office|my)([/?#]|$)/;

/**
 * Signing in or out, or confirming an email address, in another tab changes what this one should show (OI-B2): the
 * session is re-read when the tab comes back. Run as an app initializer.
 */
export function watchSessionOnReturn(): void {
  const document = inject(DOCUMENT);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const onChange = async () => {
    if (document.visibilityState !== 'visible' || auth.outage()) return;
    const signedIn = auth.isAuthenticated();
    await auth.refresh();
    if (signedIn && !auth.isAuthenticated() && SIGNED_IN_ONLY.test(router.url)) {
      await router.navigate(['/signed-out'], { queryParams: { return: router.url } });
    }
  };
  const listener = () => void onChange();
  document.addEventListener('visibilitychange', listener);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', listener));
}
