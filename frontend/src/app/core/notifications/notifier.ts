import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injector, Service, inject } from '@angular/core';

/**
 * Feedback channel for quick, non-blocking messages (snackbar) and screen-reader announcements.
 * The snackbar (and CDK overlay) is loaded on first use to keep the initial bundle small.
 */
@Service()
export class Notifier {
  readonly #injector = inject(Injector);
  readonly #announcer = inject(LiveAnnouncer);

  /** Success of a quick action. Snackbars announce themselves politely. */
  success(message: string): void {
    void this.#open(message, 5000, 'polite');
  }

  /** Something to read and act on: polite, and up as long as a failure. */
  info(message: string): void {
    void this.#open(message, 10000, 'polite');
  }

  /** Non-field failure the user should notice. */
  error(message: string): void {
    void this.#open(message, 10000, 'assertive');
  }

  /** Announce a status change without visible UI (e.g. "24 users found"). */
  announce(message: string): void {
    void this.#announcer.announce(message, 'polite');
  }

  async #open(message: string, duration: number, politeness: 'polite' | 'assertive'): Promise<void> {
    const { MatSnackBar } = await import('@angular/material/snack-bar');
    const ref = this.#injector.get(MatSnackBar).open(message, 'Dismiss', { duration, politeness });
    // The message must not cover the control that has focus, such as the button of the row just changed (WCAG 2.4.11).
    ref.afterOpened().subscribe(() => {
      const focused = document.activeElement;
      if (!focused || focused === document.body) return;
      // A tall region such as the focused list is left where it is: "nearest" would jump to its other end.
      if (focused.getBoundingClientRect().height < window.innerHeight / 2)
        focused.scrollIntoView?.({ block: 'nearest' });
    });
  }
}
