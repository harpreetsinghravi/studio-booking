import { Component, input } from '@angular/core';

/** SCR-17 system page body: a short, centred message with one action projected in. The h1 receives focus. */
@Component({
  selector: 'app-system-message',
  template: `
    <section class="system">
      <span class="band" aria-hidden="true"></span>
      <h1 class="title" tabindex="-1">{{ heading() }}</h1>
      <p class="body">{{ message() }}</p>
      <div class="action"><ng-content /></div>
    </section>
  `,
  styles: `
    .system {
      max-width: 40rem;
      margin: var(--space-7) auto;
    }
    /* m11: throwing lines (brand.md: ridges left by the potter's fingers). The public shell turns it on. */
    .band {
      display: var(--app-system-band, none);
      width: 96px;
      height: 19px;
      margin-bottom: var(--space-4);
      background: repeating-linear-gradient(var(--c-accent) 0 3px, transparent 3px 8px);
    }
    .title {
      margin: 0 0 var(--space-4);
      font-family: var(--font-display);
      font-weight: 600;
      font-size: var(--app-system-title-size, clamp(1.75rem, 4vw, 2.5rem));
      line-height: 1.12;
      outline: none;
    }
    .body {
      margin: 0 0 var(--space-5);
      font-size: 1.1875rem;
      line-height: 1.75rem;
      max-width: var(--measure);
    }
  `,
})
export class SystemMessage {
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
}
