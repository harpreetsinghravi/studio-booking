import type { StaffClassListItem } from '../../api/types.gen';
import type { StatusTone } from '../../shared/ui/status-chip/status-chip';
import type { IconName } from '../../shared/ui/icon/icon-name';

export interface ClassStatusChip {
  readonly label: string;
  readonly tone: StatusTone;
  readonly icon: IconName;
  readonly filled?: boolean;
}

/** The chip for a class in the back office (SCR-11, SCR-13). */
export function classStatus(item: StaffClassListItem): ClassStatusChip {
  if (item.status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral', icon: 'close' };
  if (item.started) {
    // A teacher looks at the roster while the class is on: that is not "Ended" (N3).
    const end = Date.parse(item.startAt) + item.durationMinutes * 60_000;
    return end > Date.now()
      ? { label: 'Started', tone: 'neutral', icon: 'radio_button_unchecked' }
      : { label: 'Ended', tone: 'neutral', icon: 'check' };
  }
  // A full class is good news: a filled circle, not a warning triangle (SCR-11 "Full ●").
  if (item.confirmedCount >= item.capacity) return { label: 'Full', tone: 'warning', icon: 'circle', filled: true };
  return { label: 'Scheduled', tone: 'success', icon: 'check_circle' };
}
