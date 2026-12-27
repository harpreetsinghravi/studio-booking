import type { StaffRole, StaffStatus } from '../../api/types.gen';
import type { StatusTone } from '../../shared/ui/status-chip/status-chip';
import type { IconName } from '../../shared/ui/icon/icon-name';

export const ROLE_LABELS: Readonly<Record<StaffRole, string>> = { TEACHER: 'Teacher', ADMIN: 'Admin' };

/** Status text + glyph + colour (tokens.md §5): Invited ● warn, Active • ok, Deactivated × neutral. */
export const STATUS_DISPLAY: Readonly<Record<StaffStatus, { label: string; tone: StatusTone; icon: IconName }>> = {
  INVITED: { label: 'Invited', tone: 'warning', icon: 'schedule' },
  ACTIVE: { label: 'Active', tone: 'success', icon: 'check_circle' },
  DEACTIVATED: { label: 'Deactivated', tone: 'neutral', icon: 'close' },
};
