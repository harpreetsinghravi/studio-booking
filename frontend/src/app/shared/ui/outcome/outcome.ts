import { Component, ElementRef, inject, input } from '@angular/core';

export type OutcomeTone = 'ok' | 'warn' | 'error' | 'info';

let nextId = 0;

/**
 * What an action ended in, where the page moves focus to it. It is said once, by taking focus, so it is no live region:
 * its accessible name is its heading and its text (NVDA reads no description of a group). Focus and outcome are then on
 * screen together, also at 320px with large text.
 */
@Component({
  selector: 'app-outcome',
  host: {
    role: 'group',
    tabindex: '-1',
    'data-restored-focus': '',
    '[attr.aria-labelledby]': 'headingId + " " + bodyId',
    '[class]': '"tone-" + tone()',
  },
  template: `
    <p class="heading" [id]="headingId">{{ heading() }}</p>
    <div class="body" [id]="bodyId"><ng-content /></div>
  `,
  styles: `
    :host {
      display: block;
      margin: 0 0 var(--space-4);
      padding: var(--space-3) var(--space-4);
      border-left: 6px solid var(--c-ink-muted);
      background: var(--c-surface);
      overflow-wrap: anywhere;
    }
    :host(.tone-ok) {
      border-color: var(--c-ok);
      background: var(--c-ok-bg);
    }
    :host(.tone-warn) {
      border-color: var(--c-warn);
      background: var(--c-warn-bg);
    }
    :host(.tone-error) {
      border-color: var(--mat-sys-error);
    }
    .heading {
      margin: 0 0 var(--space-2);
      font: 600 1.25rem/1.2 var(--font-display);
    }
    :host(.tone-ok) .heading {
      color: var(--c-ok);
    }
    :host(.tone-warn) .heading {
      color: var(--c-warn);
    }
    // Sentences are paragraphs of their own, so that they aren't read as one run of words.
    .body {
      margin: 0;
    }
    @media (max-width: 359.98px) {
      :host {
        padding-inline: var(--space-2);
      }
    }
  `,
})
export class Outcome {
  readonly heading = input.required<string>();
  readonly tone = input<OutcomeTone>('info');
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly headingId = `outcome-heading-${++nextId}`;
  protected readonly bodyId = `outcome-body-${nextId}`;

  /** Focus it, with its start in view. */
  focus(): void {
    const element = this.#host.nativeElement;
    element.focus({ preventScroll: true });
    const { top, bottom } = element.getBoundingClientRect();
    const height = element.ownerDocument.documentElement.clientHeight;
    if (top < 0 || bottom > height) {
      element.scrollIntoView?.({ block: top < 0 || bottom - top > height ? 'start' : 'nearest' });
    }
  }
}
