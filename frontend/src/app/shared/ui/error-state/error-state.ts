import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { telHref } from '../../util/tel-href';
import { AppIcon } from '../icon/app-icon';

/** Load failure for a data area: what failed, a retry, and a support reference. */
@Component({
  selector: 'app-error-state',
  imports: [MatButtonModule, MatIconModule, AppIcon],
  template: `
    <div class="error" role="alert">
      <mat-icon class="icon" aria-hidden="true" [appIcon]="'error'" />
      @if (heading(); as text) {
        <h2 class="heading">{{ text }}</h2>
      }
      <p class="message">
        {{ message() }}
        @if (phone(); as number) {
          Or call the studio on <a class="phone" [href]="telHref(number)">{{ number }}</a>.
        }
      </p>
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
      align-items: flex-start;
      padding: var(--space-6) 0;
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
    .phone {
      white-space: nowrap;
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
  /** The studio's phone, where calling is a way out (_shared.md G5). */
  readonly phone = input<string>();
  readonly reference = input<string>();
  readonly retry = output();
  protected readonly telHref = telHref;
}
