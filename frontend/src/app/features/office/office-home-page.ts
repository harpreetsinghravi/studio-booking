import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { PageHeader } from '../../shared/ui/page-header/page-header';

/** Staff land here until the class list (SCR-11) exists in slice 1b. */
@Component({
  selector: 'app-office-home-page',
  imports: [PageHeader, MatButtonModule, RouterLink],
  template: `
    <app-page-header heading="Overview" />
    <p>Welcome, {{ auth.user()?.name }}.</p>
    <p>Create a class and it appears on the public schedule. The class list and rosters are coming soon.</p>
    <p class="actions">
      <a matButton="filled" routerLink="/office/classes/new">Create a class</a>
      @if (auth.hasRole('ADMIN')) {
        <a matButton="outlined" routerLink="/office/staff">Staff accounts</a>
      }
    </p>
  `,
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
  `,
})
export class OfficeHomePage {
  protected readonly auth = inject(AuthStore);
}
