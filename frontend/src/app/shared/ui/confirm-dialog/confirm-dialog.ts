import { Component, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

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
  /**
   * Customer pages: the safe choice is the filled button and the destructive one the outlined, so that the safe one
   * carries the weight. Where the window can't hold the whole dialog, it opens at its question.
   */
  readonly safeFirst?: boolean;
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
      <button
        [matButton]="data.safeFirst ? 'filled' : 'text'"
        type="button"
        aria-describedby="confirm-consequence"
        [mat-dialog-close]="false"
        cdkFocusInitial
      >
        {{ data.cancelLabel ?? 'Cancel' }}
      </button>
      <button
        [matButton]="data.safeFirst ? 'outlined' : 'filled'"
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
      --mat-button-outlined-label-text-color: var(--mat-sys-error);
      --mat-button-outlined-outline-color: var(--mat-sys-error);
    }
  `,
})
export class ConfirmDialog {
  protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);

  constructor() {
    if (!this.data.safeFirst) return;
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // D8: focus on a button below the fold would open the dialog scrolled past what it asks. The title then takes the
    // focus: its name is the question, and the buttons are next in the tab order.
    inject(MatDialogRef)
      .afterOpened()
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const surface = host.closest<HTMLElement>('.mat-mdc-dialog-surface');
        const title = host.querySelector<HTMLElement>('h2');
        if (!surface || !title || surface.scrollHeight <= surface.clientHeight) return;
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
        surface.scrollTop = 0;
      });
  }
}
