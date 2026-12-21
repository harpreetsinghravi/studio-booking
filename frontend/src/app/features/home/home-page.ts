import { Component, inject } from '@angular/core';
import { AuthStore } from '../../core/auth/auth-store';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';

/** Landing page after sign-in. Each app replaces it with its role-specific home (e.g. "My queue"). */
@Component({
  selector: 'app-home-page',
  imports: [PageHeader, EmptyState],
  template: `
    <app-page-header heading="Home" [context]="'Signed in as ' + (auth.user()?.displayName ?? '')" />
    <app-empty-state
      icon="dashboard"
      heading="Nothing to show yet"
      message="Your work will appear here as features are added to this application."
    />
  `,
})
export class HomePage {
  protected readonly auth = inject(AuthStore);
}
