import { MatDialog } from '@angular/material/dialog';
import { Observable, map } from 'rxjs';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';

// Apart from unsaved-work.ts, which is part of the first page load: this brings Material's dialog along.
/** SCR-12's question before entries are thrown away. */
export function askToLeave(dialog: MatDialog, lost: string): Observable<boolean> {
  return dialog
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
}
