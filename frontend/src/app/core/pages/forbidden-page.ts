import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';

@Component({
  selector: 'app-forbidden-page',
  imports: [PageHeader, EmptyState, MatButtonModule, RouterLink],
  template: `
    <app-page-header heading="You don’t have access to this page" />
    <app-empty-state
      icon="lock"
      heading="Access is limited to certain roles"
      message="If you need access, ask your administrator to update your role."
    >
      <a matButton="outlined" routerLink="/home">Go to home</a>
    </app-empty-state>
  `,
})
export class ForbiddenPage {}
