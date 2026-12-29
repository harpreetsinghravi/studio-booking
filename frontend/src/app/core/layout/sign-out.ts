import { inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthStore, SignOutUnconfirmed } from '../auth/auth-store';
import { ReturnClass } from '../auth/return-class';
import { Notifier } from '../notifications/notifier';
import { askToLeave } from '../unsaved/ask-to-leave';
import { UnsavedWork } from '../unsaved/unsaved-work';

/** Key of the navigation state that the sign-in page reads. */
export const SIGNED_OUT = 'signedOut';
export const SIGNED_OUT_MESSAGE = 'You’ve been signed out.';
export const SIGN_OUT_FAILED = 'We couldn’t sign you out. You’re still signed in. Try again.';
export const SIGN_OUT_UNCONFIRMED = 'We couldn’t confirm that you’re signed out. Check your connection and try again.';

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
    const person = auth.user()?.id;
    const staff = auth.isStaff();
    const lost = work.page?.unsavedChanges();
    if (lost && !(await firstValueFrom(askToLeave(dialog, lost)))) return;
    // Someone else signed in in another tab while the question was open: they did not ask to be signed out (S3).
    if (auth.user()?.id !== person) return;
    try {
      await auth.signOut();
    } catch (error) {
      notifier.error(error instanceof SignOutUnconfirmed ? SIGN_OUT_UNCONFIRMED : SIGN_OUT_FAILED);
      return;
    }
    // Signing out on purpose keeps nothing.
    work.page?.discard();
    work.forget();
    returnClass.forget();
    // Staff are told on the page they land on (AC-02.4). Navigation state: not in the address, gone with the next page.
    await (staff
      ? router.navigateByUrl('/sign-in', { state: { [SIGNED_OUT]: true } })
      : router.navigateByUrl('/sign-in'));
  };
}
