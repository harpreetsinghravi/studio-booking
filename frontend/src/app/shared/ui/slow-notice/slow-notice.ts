import { Component, DestroyRef, inject, signal } from '@angular/core';

export const SLOW_AFTER_MS = 5000;

/** G5: put it beside a skeleton. After 5 s of loading it says so; the live region exists from the start. */
@Component({
  selector: 'app-slow-notice',
  host: { role: 'status' },
  template: `@if (slow()) {
    Still loading. Check your connection.
  }`,
  styles: `
    :host {
      display: block;
      min-height: 1.5rem;
      color: var(--c-ink-muted);
    }
  `,
})
export class SlowNotice {
  protected readonly slow = signal(false);

  constructor() {
    const timer = setTimeout(() => this.slow.set(true), SLOW_AFTER_MS);
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }
}
