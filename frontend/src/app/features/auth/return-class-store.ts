import { Service, Signal, computed } from '@angular/core';
import { getClassDetailsResource } from '../../api/@angular/common.gen';
import { type RememberedClass, isClassPath } from '../../core/auth/return-class';

/** The class that a sign-in or sign-up will lead back to, for the form to name it (SCR-04). */
@Service({ autoProvided: false })
export class ReturnClassStore {
  /** Call from an injection context. Null for any other return path, and while or if the class can't be read. */
  read(returnPath: Signal<string | undefined>): Signal<RememberedClass | null> {
    const resource = getClassDetailsResource(() => {
      const path = returnPath();
      return isClassPath(path) ? { path: { classId: path.slice('/classes/'.length) } } : undefined;
    });
    return computed(() => {
      const path = returnPath();
      return isClassPath(path) && resource.hasValue() ? { path, title: resource.value().title } : null;
    });
  }
}
