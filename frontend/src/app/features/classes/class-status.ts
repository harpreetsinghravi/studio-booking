import type { StaffClassListItem } from '../../api/types.gen';
import type { StatusTone } from '../../shared/ui/status-chip/status-chip';

export interface ClassStatusChip {
  readonly label: string;
  readonly tone: StatusTone;
  readonly icon?: string;
  readonly filled?: boolean;
}

/** The chip for a class in the back office (SCR-11, SCR-13). */
export function classStatus(item: StaffClassListItem): ClassStatusChip {
  if (item.status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral', icon: 'close' };
  if (item.started) return { label: 'Ended', tone: 'neutral', icon: 'check' };
  // A full class is good news: a filled circle, not a warning triangle (SCR-11 "Full ●").
  if (item.confirmedCount >= item.capacity) return { label: 'Full', tone: 'warning', icon: 'circle', filled: true };
  return { label: 'Scheduled', tone: 'success' };
}
