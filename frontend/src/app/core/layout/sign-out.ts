import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStore } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';

export const SIGN_OUT_FAILED = 'We couldn’t sign you out. You’re still signed in. Try again.';

/** The shells' Sign out action: leaves for the sign-in page only when the session has really ended. */
export function injectSignOut(): () => Promise<void> {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const notifier = inject(Notifier);
  return async () => {
    try {
      await auth.signOut();
    } catch {
      notifier.error(SIGN_OUT_FAILED);
      return;
    }
    await router.navigateByUrl('/sign-in');
  };
}
