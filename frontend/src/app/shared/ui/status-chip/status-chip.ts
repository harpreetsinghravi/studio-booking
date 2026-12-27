import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { AppIcon } from '../icon/app-icon';
import type { IconName } from '../icon/icon-name';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const DEFAULT_ICONS: Record<StatusTone, IconName> = {
  neutral: 'radio_button_unchecked',
  info: 'info',
  success: 'check_circle',
  warning: 'warning',
  danger: 'block',
};

/** Non-interactive status label: text + icon + colour, never colour alone (WCAG 1.4.1). */
@Component({
  selector: 'app-status-chip',
  imports: [MatIconModule, AppIcon],
  host: { '[class]': '"chip tone-" + tone()' },
  template: `<mat-icon class="icon" [class.filled]="filled()" aria-hidden="true" [appIcon]="resolvedIcon()" /><span>{{
      label()
    }}</span>`,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      vertical-align: middle;
      min-height: 28px;
      box-sizing: border-box;
      padding: 0 var(--space-3) 0 var(--space-2);
      border: 1px solid currentColor;
      border-radius: 8px;
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
    }
    .icon {
      // The label is one unbroken line: at large text it is the chip that runs out of room, never the icon.
      flex-shrink: 0;
      width: 16px;
      height: 16px;
      font-size: 16px;
    }
    .icon.filled {
      font-variation-settings: 'FILL' 1;
    }
    :host(.tone-neutral) {
      background: var(--status-neutral-bg);
      color: var(--status-neutral-fg);
    }
    :host(.tone-info) {
      background: var(--status-info-bg);
      color: var(--status-info-fg);
    }
    :host(.tone-success) {
      background: var(--status-success-bg);
      color: var(--status-success-fg);
    }
    :host(.tone-warning) {
      background: var(--status-warning-bg);
      color: var(--status-warning-fg);
    }
    :host(.tone-danger) {
      background: var(--status-danger-bg);
      color: var(--status-danger-fg);
    }
  `,
})
export class StatusChip {
  readonly label = input.required<string>();
  readonly tone = input<StatusTone>('neutral');
  readonly icon = input<IconName>();
  /** The icon's solid form. */
  readonly filled = input(false);
  protected readonly resolvedIcon = computed(() => this.icon() ?? DEFAULT_ICONS[this.tone()]);
}
