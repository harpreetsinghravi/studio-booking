import { inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { CanDeactivateFn } from '@angular/router';
import { AuthStore } from '../auth/auth-store';
import { askToLeave } from './ask-to-leave';
import { HasUnsavedChanges } from './unsaved-work';

/**
 * SCR-09, SCR-12: asks before a half-filled form is left. It never holds back the signed-out or refused pages: whoever has
 * lost access has nothing they could save.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page, _route, _state, next) => {
  const lost = page.unsavedChanges();
  if (!lost || !inject(AuthStore).isAuthenticated() || next.url.includes('/forbidden')) return true;
  return askToLeave(inject(MatDialog), lost);
};
