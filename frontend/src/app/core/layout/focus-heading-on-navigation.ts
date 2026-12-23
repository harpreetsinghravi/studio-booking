import { DestroyRef, Injector, afterNextRender, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * After each client-side navigation (not the page load) moves focus to the new page's h1 so keyboard and
 * screen-reader users know the page changed (shared page rule G1). Call from a shell's constructor.
 */
export function focusHeadingOnNavigation(): void {
  const injector = inject(Injector);
  const subscription = inject(Router)
    // Navigation 1 is the page load itself: focus stays at the top so the skip link is the first Tab stop.
    .events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd && event.id > 1))
    .subscribe(() => {
      // Unless the page has put focus back where it was (Back to the schedule).
      afterNextRender(
        () => {
          if (document.activeElement?.hasAttribute('data-restored-focus')) return;
          document.querySelector<HTMLElement>('main h1')?.focus();
        },
        { injector },
      );
    });
  inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
}
