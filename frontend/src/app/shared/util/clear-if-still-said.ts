import type { LiveAnnouncer } from '@angular/cdk/a11y';

/**
 * Removes a "busy" announcement once `announced` has written it (clearing sooner could be undone by the delayed write),
 * and only if it is still what stands there: the announcer has one text for the whole app, and a result announced
 * meanwhile shares the promise and is what was written.
 */
export function clearIfStillSaid(announcer: LiveAnnouncer, announced: Promise<void>, document: Document, busy: string) {
  void announced.then(() => {
    if (document.querySelector('.cdk-live-announcer-element')?.textContent === busy) announcer.clear();
  });
}
