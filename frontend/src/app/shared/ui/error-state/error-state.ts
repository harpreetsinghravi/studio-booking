import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

/** Load failure for a data area: what failed, a retry, and a support reference. */
@Component({
  selector: 'app-error-state',
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="error" role="alert">
      <mat-icon class="icon" aria-hidden="true" fontIcon="error" />
      <h2 class="heading">{{ heading() }}</h2>
      <p class="message">{{ message() }}</p>
      <button matButton="outlined" type="button" (click)="retry.emit()">Try again</button>
      @if (reference(); as ref) {
        <p class="reference">
          Support reference: <span class="tabular-nums">{{ ref }}</span>
        </p>
      }
    </div>
  `,
  styles: `
    .error {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--space-7) var(--space-4);
      gap: var(--space-2);
    }
    .icon {
      width: 40px;
      height: 40px;
      font-size: 40px;
      color: var(--mat-sys-error);
    }
    .heading {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .message {
      margin: 0 0 var(--space-2);
      max-width: 60ch;
      color: var(--mat-sys-on-surface-variant);
    }
    .reference {
      margin: var(--space-2) 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ErrorState {
  readonly heading = input('This information couldn’t be loaded');
  readonly message = input('Your data is safe. Try again, and if the problem continues, contact support.');
  readonly reference = input<string>();
  readonly retry = output();
}
