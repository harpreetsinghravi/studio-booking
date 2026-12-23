import { Component, ElementRef, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { ErrorSummaryItem } from '../../util/field-errors';

export type { ErrorSummaryItem };

/**
 * GOV.UK error-summary pattern: shown at the top of a form after a failed submit,
 * lists every error as a link to its field, and receives focus.
 */
@Component({
  selector: 'app-error-summary',
  imports: [RouterLink],
  host: {
    class: 'error-summary',
    tabindex: '-1',
    role: 'alert',
    'aria-labelledby': 'error-summary-title',
    'aria-describedby': 'error-summary-list',
  },
  template: `
    <h2 id="error-summary-title" class="title">There is a problem</h2>
    <ul class="list" id="error-summary-list">
      @for (item of items(); track item.message) {
        <li>
          @if (item.targetId) {
            <a [href]="'#' + item.targetId" (click)="focusField($event, item.targetId)">{{ item.message }}</a>
          } @else {
            {{ item.message }}
          }
          @if (item.link; as link) {
            @if (link.route) {
              <a class="inline" [routerLink]="link.route">{{ link.text }}</a>{{ link.after }}
            } @else {
              <a class="inline" [href]="link.href" target="_blank" rel="noopener">{{ link.text }}</a>{{ link.after }}
            }
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-5);
      padding: var(--space-4);
      border-left: 6px solid var(--mat-sys-error);
      border-radius: var(--radius-m);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      outline: none;
    }
    :host:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .title {
      margin: 0 0 var(--space-2);
      font: var(--mat-sys-title-medium);
      font-weight: 700;
    }
    .list {
      margin: 0;
      padding-left: var(--space-5);
    }
    a {
      display: inline-block;
      vertical-align: top; /* keeps the list marker level with the first line */
      min-block-size: 24px; /* WCAG 2.2 SC 2.5.8 target size */
      padding-block: 2px;
      color: inherit;
      font-weight: 600;
    }
    /* Part of its sentence, so that it wraps with it (2.5.8 exempts a link in text). */
    a.inline {
      display: inline;
    }
  `,
})
export class ErrorSummary {
  readonly items = input.required<readonly ErrorSummaryItem[]>();
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  focus(): void {
    this.#host.nativeElement.focus();
  }

  protected focusField(event: Event, id: string): void {
    event.preventDefault();
    const field = document.getElementById(id);
    field?.focus();
    field?.scrollIntoView({ block: 'center' });
  }
}
