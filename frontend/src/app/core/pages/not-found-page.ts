import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';

@Component({
  selector: 'app-not-found-page',
  imports: [PageHeader, EmptyState, MatButtonModule, RouterLink],
  template: `
    <app-page-header heading="Page not found" />
    <app-empty-state
      icon="travel_explore"
      heading="This page doesn’t exist or has moved"
      message="Check the address, or start again from the home page."
    >
      <a matButton="outlined" routerLink="/home">Go to home</a>
    </app-empty-state>
  `,
})
export class NotFoundPage {}
