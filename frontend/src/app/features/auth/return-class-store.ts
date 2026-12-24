import { Service, Signal, computed } from '@angular/core';
import { getClassDetailsResource } from '../../api/@angular/common.gen';
import { type RememberedClass, isClassPath } from '../../core/auth/return-class';

/** The class that a sign-in or sign-up will lead back to, for the form to name it (SCR-04). */
@Service({ autoProvided: false })
export class ReturnClassStore {
  /** Call from an injection context. Null for any other return path, and while or if the class can't be read. */
  read(returnPath: Signal<string | undefined>): Signal<(RememberedClass & { readonly bookable: boolean }) | null> {
    const resource = getClassDetailsResource(() => {
      const path = returnPath();
      return isClassPath(path) ? { path: { classId: path.slice('/classes/'.length) } } : undefined;
    });
    return computed(() => {
      const path = returnPath();
      if (!isClassPath(path) || !resource.hasValue()) return null;
      const { title, status, started, availability } = resource.value();
      return { path, title, bookable: status === 'SCHEDULED' && !started && availability === 'AVAILABLE' };
    });
  }
}
