import { DestroyRef, inject, signal } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';

const DOUBLE_CLICK_MS = 500;

/**
 * The second click of a double click on what opened a question, or changed it, must not answer or close it: for a moment
 * nothing the pointer does counts. The keyboard is not affected, Escape included. The host has the static class
 * `opening` too (a binding arrives with the first change detection, which a quick second click can beat) and
 * `pointer-events: none` for it. Call from an injection context; `arm()` starts the moment again.
 */
export function openingGuard<T>(ref: MatDialogRef<T>) {
  const opening = signal(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (): void => {
    ref.disableClose = true;
    opening.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => {
      ref.disableClose = false;
      opening.set(false);
    }, DOUBLE_CLICK_MS);
  };
  ref.keydownEvents().subscribe((event) => {
    if (opening() && event.key === 'Escape') ref.close();
  });
  inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  arm();
  return { opening: opening.asReadonly(), arm };
}
