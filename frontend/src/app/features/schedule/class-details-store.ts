import { Service, Signal } from '@angular/core';
import { getClassDetailsResource } from '../../api/@angular/common.gen';

/** One class's public details (SCR-02). */
@Service({ autoProvided: false })
export class ClassDetailsStore {
  /** Call from an injection context. */
  read(id: Signal<string>) {
    return getClassDetailsResource(() => ({ path: { classId: id() } }));
  }
}
