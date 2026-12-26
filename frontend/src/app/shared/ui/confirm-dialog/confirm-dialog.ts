import { Component, DestroyRef, ElementRef, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

const DOUBLE_CLICK_MS = 500;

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
   * carries the weight.
   */
  readonly safeFirst?: boolean;
}

/**
 * Confirmation for destructive or irreversible actions only. Focus starts on Cancel, or on the question where the
 * window can't hold the whole dialog.
 * Usage: dialog.open(ConfirmDialog, { data }).afterClosed() → true when confirmed.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [MatDialogModule, MatButtonModule],
  // `opening` is also a static class: a binding arrives with the first change detection, which a quick second click
  // can beat.
  host: { class: 'opening', '(focusin)': 'openAtTheQuestion()', '[class.opening]': 'opening()' },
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
    :host(.opening) {
      pointer-events: none;
    }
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

  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #ref = inject<MatDialogRef<ConfirmDialog, boolean>>(MatDialogRef);
  #opened = false;

  /**
   * The second click of a double click on the button that asks: it closed the question by landing beside it, and on a
   * phone could have answered it (Q3). For a moment nothing the pointer does counts; the keyboard is not affected.
   */
  protected readonly opening = signal(true);

  constructor() {
    this.#ref.disableClose = true;
    const settled = setTimeout(() => {
      this.#ref.disableClose = false;
      this.opening.set(false);
    }, DOUBLE_CLICK_MS);
    this.#ref.keydownEvents().subscribe((event) => {
      if (this.opening() && event.key === 'Escape') this.#ref.close();
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(settled));
  }

  /**
   * D8: focus on a button below the fold opens the dialog scrolled past what it asks. The title then takes the focus:
   * its name is the question, and the buttons are next in the tab order. Run by the dialog's own first focus, which is
   * when its size is known.
   */
  protected openAtTheQuestion(): void {
    if (this.#opened) return;
    this.#opened = true;
    queueMicrotask(() => {
      const host = this.#host.nativeElement;
      const surface = host.closest<HTMLElement>('.mat-mdc-dialog-surface');
      const title = host.querySelector<HTMLElement>('h2');
      if (!surface || !title || surface.scrollHeight <= surface.clientHeight) return;
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      surface.scrollTop = 0;
    });
  }
}
