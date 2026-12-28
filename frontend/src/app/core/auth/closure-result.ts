import { Service, signal } from '@angular/core';

/**
 * `closed`: the server said so. `unsure`: the answer was lost and the session is gone, which closing does, and so can
 * other things. The page that says either is reached only through this.
 */
export type ClosureOutcome = 'closed' | 'unsure';

/** Memory only, and nothing about the person. */
@Service()
export class ClosureResult {
  readonly #outcome = signal<ClosureOutcome | null>(null);
  readonly outcome = this.#outcome.asReadonly();

  set(outcome: ClosureOutcome | null): void {
    this.#outcome.set(outcome);
  }
}
