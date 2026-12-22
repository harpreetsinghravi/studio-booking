import { DOCUMENT, DestroyRef, inject } from '@angular/core';

const CONTROL = 'button, a[href], [role="button"][tabindex]';

/**
 * Gives a clicked button or link the focus, which Safari (and Firefox on macOS) do not do by themselves. Whatever it
 * opens (dialog, drawer, menu) remembers the focused element and returns focus to it when closed, so no opener needs
 * its own handling. The listener runs in the capture phase: before the control's own click handler opens anything.
 * Call once, at start-up.
 */
export function focusClickedControls(): void {
  const document = inject(DOCUMENT);
  const focus = (event: Event): void => {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROL) : null;
    if (!control || control === document.activeElement || isImplicitSubmission(event, control, document)) return;
    // No ring for a pointer press; a keyboard user's control is focused already.
    control.focus({ preventScroll: true, focusVisible: false });
  };
  document.addEventListener('click', focus, { capture: true });
  inject(DestroyRef).onDestroy(() => document.removeEventListener('click', focus, { capture: true }));
}

/**
 * Enter in a form field makes the browser fire a click (`detail` 0: no pointer) on the form's submit button. That is
 * not a press of the button: focus stays in the field, where its ring shows (WCAG 2.4.7).
 */
function isImplicitSubmission(event: Event, control: HTMLElement, document: Document): boolean {
  return (
    (event as MouseEvent).detail === 0 &&
    control instanceof HTMLButtonElement &&
    control.type === 'submit' &&
    !!control.form?.contains(document.activeElement)
  );
}
