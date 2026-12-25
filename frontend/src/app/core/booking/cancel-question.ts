import type { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { studioParts } from '../../shared/util/studio-date';

/** "Tue 12 Jan", in studio time. */
export function shortStudioDay(value: string): string {
  const { weekday, day, month } = studioParts(value);
  return `${weekday} ${day} ${month}`;
}

/** SCR-08 and SCR-02: the question before a customer's cancellation, in the public pages' dress (D1). */
export function askToCancel(dialog: MatDialog, title: string, startAt: string): MatDialogRef<ConfirmDialog, boolean> {
  return dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
    data: {
      title: `Cancel your booking for ${title} on ${shortStudioDay(startAt)}?`,
      message:
        'If someone is on the waitlist, your seat goes to them. If not, others can book it. You can book again only while seats are left.',
      confirmLabel: 'Cancel booking',
      cancelLabel: 'Keep my seat',
      destructive: true,
      safeFirst: true,
    },
    panelClass: 'public-dialog',
    width: '28rem',
    maxWidth: 'calc(100vw - 32px)',
  });
}
