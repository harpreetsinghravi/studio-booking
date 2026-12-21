import { DestroyRef, Injector, afterNextRender, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * After each client-side navigation (not the first load) moves focus to the new page's h1 so keyboard and
 * screen-reader users know the page changed (shared page rule G1). Call from a shell's constructor.
 */
export function focusHeadingOnNavigation(): void {
  const injector = inject(Injector);
  const subscription = inject(Router)
    .events.pipe(filter((event) => event instanceof NavigationEnd))
    .subscribe(() => {
      afterNextRender(() => document.querySelector<HTMLElement>('main h1')?.focus(), { injector });
    });
  inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
}
