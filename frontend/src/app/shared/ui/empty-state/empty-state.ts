import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** Explains why an area is empty and how to fill it (NN/g empty-state guidelines). Project the action(s). */
@Component({
  selector: 'app-empty-state',
  imports: [MatIconModule],
  template: `
    <div class="empty" role="status">
      <mat-icon class="icon" aria-hidden="true" [fontIcon]="icon()" />
      <h2 class="heading">{{ heading() }}</h2>
      @if (message(); as text) {
        <p class="message">{{ text }}</p>
      }
      <div class="actions"><ng-content /></div>
    </div>
  `,
  styles: `
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--space-7) var(--space-4);
    }
    .icon {
      width: 40px;
      height: 40px;
      font-size: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    .heading {
      margin: var(--space-3) 0 0;
      font: var(--mat-sys-title-medium);
    }
    .message {
      margin: var(--space-2) 0 0;
      max-width: 60ch;
      color: var(--mat-sys-on-surface-variant);
    }
    .actions {
      margin-top: var(--space-4);
      display: flex;
      gap: var(--space-2);
    }
  `,
})
export class EmptyState {
  readonly icon = input('inbox');
  readonly heading = input.required<string>();
  readonly message = input<string>();
}
