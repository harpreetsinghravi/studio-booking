import type { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { shortStudioDay } from './cancel-question';

/** SCR-08 and SCR-02: the question before leaving a waitlist, in the public pages' dress. */
export function askToLeave(
  dialog: MatDialog,
  title: string,
  startAt: string,
  position: number | null,
): MatDialogRef<ConfirmDialog, boolean> {
  const place = position ? `You’re number ${position}. ` : '';
  return dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
    data: {
      title: `Leave the waitlist for ${title} on ${shortStudioDay(startAt)}?`,
      message: `${place}If you join again, you go to the end of the list.`,
      confirmLabel: 'Leave waitlist',
      cancelLabel: 'Keep my place',
      destructive: true,
      safeFirst: true,
    },
    panelClass: 'public-dialog',
    width: '28rem',
    maxWidth: 'calc(100vw - 32px)',
  });
}
