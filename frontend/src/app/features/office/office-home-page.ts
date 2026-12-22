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
    @if (auth.hasRole('ADMIN')) {
      <p>You can manage staff accounts here. Classes and rosters are coming soon.</p>
      <a matButton="filled" routerLink="/office/staff">Staff accounts</a>
    } @else {
      <p>Classes and rosters are coming soon.</p>
    }
  `,
})
export class OfficeHomePage {
  protected readonly auth = inject(AuthStore);
}
