import { Service } from '@angular/core';

/**
 * Counts the bookings, cancellations, joinings and leavings that a press has started and that aren't over yet, so that a
 * session that ends meanwhile can be told apart from one that ends on an idle page (SCR-17).
 */
@Service()
export class ActionsUnderWay {
  #count = 0;

  get any(): boolean {
    return this.#count > 0;
  }

  async during<T>(action: () => Promise<T>): Promise<T> {
    this.#count++;
    try {
      return await action();
    } finally {
      this.#count--;
    }
  }
}
