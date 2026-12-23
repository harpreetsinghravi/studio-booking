import { inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { ReturnClass } from '../auth/return-class';
import { Notifier } from '../notifications/notifier';
import { askToLeave } from '../unsaved/ask-to-leave';
import { UnsavedWork } from '../unsaved/unsaved-work';

export const SIGN_OUT_FAILED = 'We couldn’t sign you out. You’re still signed in. Try again.';

/**
 * The shells' Sign out action: asks first when a form would be lost, and leaves for the sign-in page only when the
 * session has really ended.
 */
export function injectSignOut(): () => Promise<void> {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const notifier = inject(Notifier);
  const dialog = inject(MatDialog);
  const work = inject(UnsavedWork);
  const returnClass = inject(ReturnClass);
  return async () => {
    const lost = work.page?.unsavedChanges();
    if (lost && !(await firstValueFrom(askToLeave(dialog, lost)))) return;
    try {
      await auth.signOut();
    } catch {
      notifier.error(SIGN_OUT_FAILED);
      return;
    }
    // Signing out on purpose keeps nothing.
    work.page?.discard();
    work.forget();
    returnClass.forget();
    await router.navigateByUrl('/sign-in');
  };
}
