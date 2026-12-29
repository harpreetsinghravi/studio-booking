import { effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { AuthStore } from './auth-store';
import { type ClosureOutcome, ClosureResult } from './closure-result';
import { ReturnClass } from './return-class';

/**
 * After closing the account (SCR-09): the session is over, nothing of the person is kept in this tab or in storage, and
 * the page that says what is known takes the place of My account in the history. Where that page can't be opened, the
 * caller shows what it would say. Call from an injection context.
 */
export function injectLeaveClosedAccount(): (outcome: ClosureOutcome) => Promise<void> {
  const auth = inject(AuthStore);
  const result = inject(ClosureResult);
  const work = inject(UnsavedWork);
  const returnClass = inject(ReturnClass);
  const router = inject(Router);
  return async (outcome) => {
    // First: pages that watch the session leave it to this.
    result.set(outcome);
    work.forget();
    returnClass.forget();
    auth.clear();
    // The page places itself: the router's scroll to the top comes after the focus and would take the heading away.
    // Refused only where the page can't be loaded: a navigation that another one overtakes (a page leaving for the
    // signed-out page) is not a failure, and that one is led here by closureDoubtGuard, which reads the result.
    await router.navigateByUrl('/account-closed', { replaceUrl: true, scroll: 'manual' }).catch(() => {
      // Not there: what was said to lead to it must not let anyone else reach it later.
      result.set(null);
    });
    await auth.refreshCsrfToken();
  };
}

/**
 * A closure that got no answer, and a session found gone by any request on any page (OI-Q15): the page that says "We're
 * not sure" takes the place of whatever is open. Run as an app initializer.
 */
export function watchClosureDoubt(): void {
  const auth = inject(AuthStore);
  const leave = injectLeaveClosedAccount();
  effect(() => {
    if (auth.closureDoubted()) untracked(() => void leave('unsure'));
  });
}
