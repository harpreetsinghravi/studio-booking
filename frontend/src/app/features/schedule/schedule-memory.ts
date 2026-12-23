import { Service } from '@angular/core';
import type { ClassSummary } from '../../api/types.gen';

/** What the schedule showed when it was left, so that Back from a class returns to the same place. */
export interface ScheduleSnapshot {
  readonly classes: readonly ClassSummary[];
  readonly nextPage: number;
  readonly totalPages: number;
}

@Service()
export class ScheduleMemory {
  snapshot: ScheduleSnapshot | null = null;
  /** The class last opened from the list, whose link takes focus again. */
  openedId: string | null = null;
  /** How far down the window that link was, so that it can be put back there. */
  openedTop: number | null = null;
}
