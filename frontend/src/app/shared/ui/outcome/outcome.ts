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
      // Room for the focus ring where it is scrolled to the top edge.
      scroll-margin-top: var(--space-2);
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
    // Where the page scrolls inside an element below a toolbar, what is above that element's edge is out of sight too.
    const edge = topEdge(element);
    if (top < edge || bottom > height) {
      element.scrollIntoView?.({ block: top < edge || bottom - top > height - edge ? 'start' : 'nearest' });
    }
  }
}

/** Where what can be seen of `element` begins: the window's top, or that of the lowest scrolling element around it. */
function topEdge(element: HTMLElement): number {
  let edge = 0;
  for (let at = element.parentElement; at; at = at.parentElement) {
    const overflow = element.ownerDocument.defaultView?.getComputedStyle(at).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') edge = Math.max(edge, at.getBoundingClientRect().top);
  }
  return edge;
}
