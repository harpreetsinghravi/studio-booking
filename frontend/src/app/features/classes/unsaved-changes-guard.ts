import { inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { CanDeactivateFn } from '@angular/router';
import { map } from 'rxjs';
import { AuthStore } from '../../core/auth/auth-store';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';

export interface HasUnsavedChanges {
  /** What would be lost ("your new class", "your changes to Pinch pots"), or null when nothing would. */
  unsavedChanges(): string | null;
}

/**
 * SCR-12: asks before a half-filled form is left. It never holds back the signed-out or refused pages: whoever has
 * lost access has nothing they could save.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page, _route, _state, next) => {
  const lost = page.unsavedChanges();
  if (!lost || !inject(AuthStore).isAuthenticated() || next.url.includes('/forbidden')) return true;
  return inject(MatDialog)
    .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: 'Leave without saving?',
        message: `${lost[0].toUpperCase()}${lost.slice(1)} will be lost.`,
        cancelLabel: 'Keep editing',
        confirmLabel: 'Leave',
      },
      maxWidth: 'calc(100vw - 32px)',
    })
    .afterClosed()
    .pipe(map((leave) => leave === true));
};
