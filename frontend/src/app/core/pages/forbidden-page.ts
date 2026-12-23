import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { AuthStore } from '../auth/auth-store';

/** SCR-17 "Access refused" (403): no data is rendered (AC-02.5, AC-03.6). */
@Component({
  selector: 'app-forbidden-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message heading="You don’t have access to this page" [message]="message()">
      <a matButton="filled" [routerLink]="auth.isStaff() ? auth.homeUrl() : '/'">{{
        auth.isStaff() ? 'Back to overview' : 'Go to the home page'
      }}</a>
    </app-system-message>
  `,
})
export class ForbiddenPage {
  protected readonly auth = inject(AuthStore);
  protected readonly message = computed(() =>
    this.auth.isStaff() ? 'This page is for the studio owner.' : 'This page is for studio staff.',
  );
}
