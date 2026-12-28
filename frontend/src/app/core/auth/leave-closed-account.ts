import { inject } from '@angular/core';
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
    work.page?.discard();
    work.forget();
    returnClass.forget();
    auth.clear();
    // The page places itself: the router's scroll to the top comes after the focus and would take the heading away.
    const opened = await router
      .navigateByUrl('/account-closed', { replaceUrl: true, scroll: 'manual' })
      .catch(() => false);
    // Not there: what was said to lead to it must not let anyone else reach it later.
    if (!opened) result.set(null);
    await auth.refreshCsrfToken();
  };
}
