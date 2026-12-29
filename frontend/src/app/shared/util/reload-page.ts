import { DOCUMENT, InjectionToken, inject } from '@angular/core';

/** Loads the page again, from the server: for a page that can no longer say who it is for. A token so tests can watch it. */
export const RELOAD_PAGE = new InjectionToken<() => void>('RELOAD_PAGE', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});
