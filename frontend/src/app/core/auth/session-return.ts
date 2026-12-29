import { DOCUMENT, DestroyRef, Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { AuthStore } from './auth-store';
import { ClosureResult } from './closure-result';

/** Pages that only make sense with a session: when it has ended elsewhere, they are left. */
const SIGNED_IN_ONLY = /^\/(office|my)([/?#]|$)/;

/**
 * Signing in or out in another tab changes what this one should show (OI-B2): the
 * session is re-read when the tab comes back. A page that shows the previous person's data is taken away, also when the
 * same person has another role by now. Run as an app initializer.
 */
export function watchSessionOnReturn(): void {
  const document = inject(DOCUMENT);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const work = inject(UnsavedWork);
  const injector = inject(Injector);
  const closure = inject(ClosureResult);
  const who = () => `${auth.user()?.id} ${auth.user()?.role}`;
  const onChange = async () => {
    if (document.visibilityState !== 'visible' || auth.outage()) return;
    const signedIn = auth.isAuthenticated();
    const before = who();
    await auth.refresh();
    if (!signedIn || !SIGNED_IN_ONLY.test(router.url)) return;
    if (!auth.isAuthenticated()) {
      void closeDialogs(injector); // also when nobody has signed in yet (S8)
      if (closure.outcome()) return; // the page about a closed account is on its way
      await router.navigate(['/signed-out'], { queryParams: { return: router.url } });
    } else if (who() !== before) {
      work.page?.discard(); // the previous person's entries: nobody is asked whether to keep them
      void closeDialogs(injector); // they outlive the page, and quote or hold what the previous person entered (S3)
      // By way of the start page: the new person's home may be the address that is open, and that would change nothing.
      await router.navigateByUrl('/', { skipLocationChange: true });
      await router.navigateByUrl(auth.homeUrl());
    }
  };
  const listener = () => void onChange();
  document.addEventListener('visibilitychange', listener);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', listener));
}

/** Loaded here and not at start-up, to keep Material's dialog out of the first page load; an open one has loaded it. */
async function closeDialogs(injector: Injector): Promise<void> {
  const library = await import('@angular/material/dialog').catch(() => null);
  if (library) injector.get(library.MatDialog).closeAll();
}
