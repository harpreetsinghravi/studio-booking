import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';

export interface ConfirmDialogData {
  /** A question naming the object, e.g. "Disable user Sam Lee?" */
  readonly title: string;
  /** The consequence, e.g. "Sam won't be able to sign in until re-enabled." */
  readonly message: string;
  /** Verb + object, e.g. "Disable user". */
  readonly confirmLabel: string;
  readonly destructive?: boolean;
  /** The safe choice. Defaults to "Cancel". */
  readonly cancelLabel?: string;
}

/**
 * Confirmation for destructive or irreversible actions only. Focus starts on Cancel.
 * Usage: dialog.open(ConfirmDialog, { data }).afterClosed() → true when confirmed.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content
      ><p id="confirm-consequence">{{ data.message }}</p></mat-dialog-content
    >
    <mat-dialog-actions align="end">
      <button matButton type="button" aria-describedby="confirm-consequence" [mat-dialog-close]="false" cdkFocusInitial>
        {{ data.cancelLabel ?? 'Cancel' }}
      </button>
      <button
        matButton="filled"
        type="button"
        aria-describedby="confirm-consequence"
        [class.destructive]="data.destructive"
        [mat-dialog-close]="true"
      >
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    h2,
    p {
      overflow-wrap: anywhere;
    }
    .destructive {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class ConfirmDialog {
  protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
}
