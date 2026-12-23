import { DOCUMENT, DestroyRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { AuthStore } from './auth-store';

/** Pages that only make sense with a session: when it has ended elsewhere, they are left. */
const SIGNED_IN_ONLY = /^\/(office|my)([/?#]|$)/;

/**
 * Signing in or out, or confirming an email address, in another tab changes what this one should show (OI-B2): the
 * session is re-read when the tab comes back. A page that shows the previous person's data is taken away, also when the
 * same person has another role by now. Run as an app initializer.
 */
export function watchSessionOnReturn(): void {
  const document = inject(DOCUMENT);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const work = inject(UnsavedWork);
  const who = () => `${auth.user()?.id} ${auth.user()?.role}`;
  const onChange = async () => {
    if (document.visibilityState !== 'visible' || auth.outage()) return;
    const signedIn = auth.isAuthenticated();
    const before = who();
    await auth.refresh();
    if (!signedIn || !SIGNED_IN_ONLY.test(router.url)) return;
    if (!auth.isAuthenticated()) {
      await router.navigate(['/signed-out'], { queryParams: { return: router.url } });
    } else if (who() !== before) {
      work.page?.discard(); // the previous person's entries: nobody is asked whether to keep them
      // By way of the start page: the new person's home may be the address that is open, and that would change nothing.
      await router.navigateByUrl('/', { skipLocationChange: true });
      await router.navigateByUrl(auth.homeUrl());
    }
  };
  const listener = () => void onChange();
  document.addEventListener('visibilitychange', listener);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', listener));
}
