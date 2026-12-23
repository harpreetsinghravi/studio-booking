import { Component, input } from '@angular/core';

/**
 * Consistent header for every page: title (the page's only h1), optional context line,
 * and actions on the right (one primary action, max two secondary).
 * Usage: <app-page-header heading="Users" context="24 users"><button pageActions ...></app-page-header>
 */
@Component({
  selector: 'app-page-header',
  template: `
    <ng-content select="[pageBreadcrumb]" />
    <header class="page-header">
      <div class="heading">
        <h1 class="title" tabindex="-1">{{ heading() }}</h1>
        @if (context(); as text) {
          <p class="context">{{ text }}</p>
        }
      </div>
      <div class="actions"><ng-content select="[pageActions]" /></div>
    </header>
  `,
  styles: `
    .page-header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: var(--space-4);
      margin-bottom: var(--space-5);
    }
    // A title typed by staff, or a sentence naming one, never widens the page (WCAG 1.4.10).
    .heading {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .title {
      margin: 0;
      font: 600 1.75rem/1.2 var(--font-display);
      color: var(--mat-sys-on-surface);
      outline: none;
    }
    .context {
      margin: var(--space-1) 0 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
})
export class PageHeader {
  readonly heading = input.required<string>();
  readonly context = input<string>();
}
