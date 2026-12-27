import { Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { AuthStore } from '../auth/auth-store';
import { safeReturnUrl } from '../auth/guards';

/**
 * SCR-17 "Signed out": the session ended or expired; signing in again returns to the same page. Where it ended during an
 * action, the page never says that nothing was done: after a lost answer that could be wrong.
 */
@Component({
  selector: 'app-signed-out-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message heading="You’ve been signed out" [message]="message">
      <a matButton="filled" routerLink="/sign-in" [queryParams]="{ return: destination() }">Sign in</a>
    </app-system-message>
  `,
})
export class SignedOutPage {
  /** From the `return` query parameter (withComponentInputBinding). */
  readonly return = input<string>();
  /** As it was when the person arrived: what is read does not change under their eyes. */
  protected readonly message = inject(AuthStore).endedDuringAction()
    ? 'For your security we signed you out. Sign in to see whether it went through.'
    : 'For your security we signed you out. Sign in again to carry on where you left off.';
  protected destination(): string | null {
    const path = safeReturnUrl(this.return(), '');
    return path || null;
  }
}
