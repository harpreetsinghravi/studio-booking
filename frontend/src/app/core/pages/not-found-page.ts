import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { AuthStore } from '../auth/auth-store';

/** SCR-17 "Not found": unknown URLs, and other people's records (FR-35). */
@Component({
  selector: 'app-not-found-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message
      heading="We can’t find that page"
      message="The link may be old or mistyped. Classes that have finished are removed from the schedule."
    >
      <a matButton="filled" [routerLink]="auth.isStaff() ? '/office' : '/sign-in'">{{
        auth.isStaff() ? 'Back to the back office' : 'Go to sign in'
      }}</a>
    </app-system-message>
  `,
})
export class NotFoundPage {
  protected readonly auth = inject(AuthStore);
}
