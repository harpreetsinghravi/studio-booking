import { Service } from '@angular/core';

/** A request can't still be waiting on the server after this long, and by then the person has looked. */
const KEPT_MS = 10 * 60_000;

/** The class-page changes a read of the person's own bookings and places can show to have happened. */
export const bookChange = (classId: string): string => `book ${classId}`;
export const joinChange = (classId: string): string => `join ${classId}`;

/**
 * Changes that were sent and got no answer, kept per person for ten minutes. A later try that is refused, from this page
 * or another, must not say that the change was not made: the earlier request may have made it. Only a read that shows
 * the change ends the doubt sooner; one that doesn't show it says nothing, as the request may still land.
 */
@Service()
export class LostAnswers {
  /** Change, then who sent it, then until when it is in doubt. */
  readonly #lost = new Map<string, Map<string, number>>();

  has(userId: string, change: string): boolean {
    const until = this.#lost.get(change)?.get(userId);
    return until !== undefined && Date.now() < until;
  }

  /** `lost` false: what became of the change is now known. */
  set(userId: string, change: string, lost: boolean): void {
    if (!lost) {
      this.#lost.get(change)?.delete(userId);
      return;
    }
    const senders = this.#lost.get(change) ?? new Map<string, number>();
    this.#lost.set(change, senders.set(userId, Date.now() + KEPT_MS));
  }

  /** A read of what everyone shares shows the change: no doubt is left, whoever sent it. */
  shown(change: string): void {
    this.#lost.delete(change);
  }
}
