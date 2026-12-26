import { ElementRef, Injector, Signal, afterNextRender, effect, inject, untracked } from '@angular/core';

/**
 * Rows that come back in another order are moved in the document, and a browser drops the focus of what it moves: a
 * keyboard or screen reader user would start again at the top of the page (WCAG 2.4.3). When `rows` change, what had the
 * focus in this component gets it back if it was moved. A row that has gone is for the page to deal with.
 *
 * Call from a component's constructor: its effects run before its template shows the new rows.
 */
export function keepRowFocus(rows: Signal<readonly unknown[]>): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const injector = inject(Injector);
  effect(() => {
    rows();
    untracked(() => {
      const document = host.ownerDocument;
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !host.contains(focused)) return;
      afterNextRender(
        () => {
          if (document.activeElement === document.body && focused.isConnected) focused.focus({ preventScroll: true });
        },
        { injector },
      );
    });
  });
}
