import { Component, DOCUMENT, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { focusInView } from '../../shared/util/focus-in-view';
import { ClosureResult } from '../auth/closure-result';

export const CLOSED_TEXT = {
  closed: {
    title: 'Your account is closed',
    message:
      'Your account is closed and your details are erased from it. We’re sending one last email to confirm it; then that copy of your address goes too. You can sign up again at any time, with no history.',
  },
  unsure: {
    title: 'We’re not sure your account was closed',
    message:
      'The connection failed while closing, and you’re no longer signed in. If an email says that your account is closed, it is. If none arrives, try to sign in: if you can, your account is still open and you can close it again.',
  },
} as const;

/** SCR-09 "Your account is closed" (AC-37.1). Nothing about the person is on it. */
@Component({
  selector: 'app-account-closed-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message [heading]="text.title" [message]="text.message">
      @if (outcome === 'unsure') {
        <a matButton="filled" routerLink="/sign-in">Sign in</a>
      } @else {
        <a matButton="filled" routerLink="/">See the schedule</a>
      }
    </app-system-message>
  `,
})
export class AccountClosedPage {
  readonly #result = inject(ClosureResult);
  /** As it was when the person arrived. */
  protected readonly outcome = this.#result.outcome() ?? 'closed';
  protected readonly text = CLOSED_TEXT[this.outcome];

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // The person was far down the page they left.
    inject(DOCUMENT).defaultView?.scrollTo?.(0, 0);
    // At 320px with large text the header fills the window: the heading is brought into it (WCAG 2.4.7).
    afterNextRender(() => {
      const heading = host.querySelector<HTMLElement>('h1');
      if (heading) focusInView(heading);
    });
    // Once left, it is not shown again: whoever uses the browser next has closed nothing.
    inject(DestroyRef).onDestroy(() => this.#result.set(null));
  }
}
