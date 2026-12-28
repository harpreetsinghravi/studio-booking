import { _IdGenerator } from '@angular/cdk/a11y';
import { Component, ElementRef, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { ErrorSummaryItem } from '../../util/field-errors';
import { focusInView } from '../../util/focus-in-view';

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
    '[attr.aria-labelledby]': 'titleId',
    '[attr.aria-describedby]': 'listId',
  },
  template: `
    <h2 [id]="titleId" class="title">There is a problem</h2>
    <ul class="list" [id]="listId">
      @for (item of items(); track item.message) {
        <li>
          @if (item.targetId) {
            <a [href]="'#' + item.targetId" (click)="focusField($event, item.targetId)">{{ item.message }}</a>
            @if (item.link) {
              &ngsp;
            }
          } @else {
            {{ item.message }}
          }
          @if (item.link; as link) {
            @if (link.route) {
              <a class="inline" [routerLink]="link.route" [queryParams]="link.query ?? null">{{ link.text }}</a>{{
                link.after
              }}
            } @else {
              <a class="inline" [href]="link.href" target="_blank" rel="noopener">{{ link.text }}</a>{{ link.after }}
            }
          }
          @if (item.more; as more) {
            @if (more.route) {
              <a class="inline" [routerLink]="more.route" [queryParams]="more.query ?? null">{{ more.text }}</a>{{
                more.after
              }}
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
      scroll-margin-top: var(--space-2); /* room for the focus ring where it is scrolled to the top edge */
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
      /* An address in a message is one long word: at 320px with large text it has to break. */
      max-width: 100%;
      overflow-wrap: anywhere;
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

  // Unique per instance: a page with two forms has two summaries, each described by its own errors.
  protected readonly titleId = inject(_IdGenerator).getId('error-summary-title-');
  protected readonly listId = inject(_IdGenerator).getId('error-summary-list-');

  /** Focus it, with its heading and first lines in view (WCAG 2.4.7). */
  focus(): void {
    focusInView(this.#host.nativeElement);
  }

  protected focusField(event: Event, id: string): void {
    event.preventDefault();
    const field = document.getElementById(id);
    field?.focus();
    field?.scrollIntoView({ block: 'center' });
  }
}
