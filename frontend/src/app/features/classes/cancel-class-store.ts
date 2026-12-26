import { Service, inject } from '@angular/core';
import { cancelClass, getStaffClass } from '../../api/sdk.gen';
import type { CancelClassResponse, StaffClass } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';

const cancelChange = (classId: string): string => `cancel class ${classId}`;

/**
 * Cancelling a class (US-31), from the roster and the class list. Remembers which cancellations got no answer: a later
 * try that is refused must not say that the class was not cancelled.
 */
@Service()
export class CancelClassStore {
  readonly #lostAnswers = inject(LostAnswers);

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
    return this.#lostAnswers.has(userId, cancelChange(classId));
  }

  remember(userId: string, classId: string, unsure: boolean): void {
    this.#lostAnswers.set(userId, cancelChange(classId), unsure);
  }
}
