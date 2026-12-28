import { Service, Signal } from '@angular/core';
import { listStaffClassesResource, listTeachersResource } from '../../api/@angular/common.gen';
import { deleteClass, getStaffClass } from '../../api/sdk.gen';
import type { ClassPeriod, StaffClass } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { UnconfirmedChange, isBusy, isOutcomeUnknown, readBack } from '../../core/http/outcome';

export const PAGE_SIZE = 10;

export interface ClassListQuery {
  readonly period: ClassPeriod;
  readonly page: number;
  /** Only this teacher's classes. */
  readonly teacherId?: string;
}

/** The back-office class list (SCR-11). Provided by the page, so a list never outlives it. */
@Service({ autoProvided: false })
export class ClassListStore {
  /** The tab that is open. Call from an injection context. */
  list(query: Signal<ClassListQuery>) {
    return listStaffClassesResource(() => ({ query: { ...query(), size: PAGE_SIZE } }));
  }

  /** How many the other tab holds: its label, and whether "No classes yet" is true. */
  count(query: Signal<Omit<ClassListQuery, 'page'>>) {
    return listStaffClassesResource(() => ({ query: { ...query(), page: 0, size: 1 } }));
  }

  /** The active staff: whom the list can be narrowed to (SCR-11). */
  teachers() {
    return listTeachersResource(() => ({}));
  }

  /** The class as it is now; `null` when there is none (any more). */
  async read(classId: string): Promise<StaffClass | null> {
    try {
      const { data } = await unwrap(getStaffClass({ path: { classId } }));
      return data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Deletes a class. `gone` when it was already not there. Throws ApiError when refused (422 class-has-history),
   * {@link UnconfirmedChange} when it cannot be told: a class still there may yet be deleted by the waiting request.
   */
  async delete(classId: string): Promise<'deleted' | 'gone'> {
    try {
      await unwrap(deleteClass({ path: { classId } }));
      return 'deleted';
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return 'gone';
      if (isBusy(error) || !isOutcomeUnknown(error)) throw error;
      if ((await readBack(error, () => this.read(classId))) === null) return 'deleted';
      throw new UnconfirmedChange();
    }
  }
}
