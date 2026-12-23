import { Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, map } from 'rxjs';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';

export interface HasUnsavedChanges {
  /** What would be lost ("your new class", "your changes to Pinch pots"), or null when nothing would. */
  unsavedChanges(): string | null;
}

/** A page with a form that signing out would throw away. */
export interface UnsavedPage extends HasUnsavedChanges {
  /** The person has agreed to lose what is entered. */
  discard(): void;
}

/**
 * Entries that are not saved yet: the open page that holds some, and those of a page that was taken away because the
 * session ended. Memory only, so they never outlive the tab (no web storage), and only their owner gets them back.
 */
@Service()
export class UnsavedWork {
  #page: UnsavedPage | null = null;
  #kept: { readonly ownerId: string; readonly value: unknown } | null = null;

  get page(): UnsavedPage | null {
    return this.#page;
  }

  /** Returns the function that takes the page off again. */
  register(page: UnsavedPage): () => void {
    this.#page = page;
    return () => {
      if (this.#page === page) this.#page = null;
    };
  }

  keep(ownerId: string, value: unknown): void {
    this.#kept = { ownerId, value };
  }

  /**
   * What `ownerId` had entered, once, to the form `isMine` recognises. Another form leaves it for the right one.
   * Anyone else gets nothing, and it is dropped. It is also dropped on sign-out ({@link forget}).
   */
  take<T>(ownerId: string, isMine: (value: T) => boolean = () => true): T | undefined {
    const kept = this.#kept;
    if (!kept) return undefined;
    if (kept.ownerId === ownerId && !isMine(kept.value as T)) return undefined;
    this.#kept = null;
    return kept.ownerId === ownerId ? (kept.value as T) : undefined;
  }

  forget(): void {
    this.#kept = null;
  }
}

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
