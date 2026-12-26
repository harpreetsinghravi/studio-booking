import { Service } from '@angular/core';

/**
 * Changes that were sent and got no answer, kept per person for as long as the app is open. A later try that is refused,
 * from this page or another, must not say that the change was not made: the earlier request may have made it.
 */
@Service()
export class LostAnswers {
  readonly #lost = new Set<string>();

  has(userId: string, change: string): boolean {
    return this.#lost.has(`${userId} ${change}`);
  }

  /** `lost` false: what became of the change is now known. */
  set(userId: string, change: string, lost: boolean): void {
    if (lost) this.#lost.add(`${userId} ${change}`);
    else this.#lost.delete(`${userId} ${change}`);
  }
}
