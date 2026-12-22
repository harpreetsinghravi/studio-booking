import { Component, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { safeReturnUrl } from '../auth/guards';

/** SCR-17 "Signed out": the session ended or expired; signing in again returns to the same page. */
@Component({
  selector: 'app-signed-out-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message
      heading="You’ve been signed out"
      message="For your security we signed you out. Sign in again to carry on where you left off."
    >
      <a matButton="filled" routerLink="/sign-in" [queryParams]="{ return: destination() }">Sign in</a>
    </app-system-message>
  `,
})
export class SignedOutPage {
  /** From the `return` query parameter (withComponentInputBinding). */
  readonly return = input<string>();
  protected destination(): string | null {
    const path = safeReturnUrl(this.return(), '');
    return path || null;
  }
}
