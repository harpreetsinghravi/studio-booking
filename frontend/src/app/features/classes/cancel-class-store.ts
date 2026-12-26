import { Service } from '@angular/core';
import { cancelClass, getStaffClass } from '../../api/sdk.gen';
import type { CancelClassResponse, StaffClass } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';

/**
 * Cancelling a class (US-31), from the roster and the class list. Remembers, for as long as the app is open, which
 * cancellations got no answer: a later try that is refused must not say that the class was not cancelled.
 */
@Service()
export class CancelClassStore {
  readonly #unanswered = new Set<string>();

  /** The class as it is now; `null` when there is none (any more). */
  async read(classId: string): Promise<StaffClass | null> {
    try {
      return (await unwrap(getStaffClass({ path: { classId } }))).data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  async cancel(classId: string): Promise<CancelClassResponse> {
    return (await unwrap(cancelClass({ path: { classId } }))).data;
  }

  unsure(userId: string, classId: string): boolean {
    return this.#unanswered.has(`${userId} ${classId}`);
  }

  remember(userId: string, classId: string, unsure: boolean): void {
    if (unsure) this.#unanswered.add(`${userId} ${classId}`);
    else this.#unanswered.delete(`${userId} ${classId}`);
  }
}
