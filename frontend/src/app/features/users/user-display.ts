import type { Role, UserStatus } from '../../api/types.gen';
import type { StatusTone } from '../../shared/ui/status-chip/status-chip';

export const ROLE_LABELS: Record<Role, string> = { ADMIN: 'Administrator', USER: 'User' };

export const STATUS_DISPLAY: Record<UserStatus, { label: string; tone: StatusTone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  LOCKED: { label: 'Locked', tone: 'warning' },
  DISABLED: { label: 'Disabled', tone: 'neutral' },
};

export const ROLES = Object.keys(ROLE_LABELS) as Role[];
export const STATUSES = Object.keys(STATUS_DISPLAY) as UserStatus[];

export function roleList(roles: readonly Role[]): string {
  return roles.map((role) => ROLE_LABELS[role]).join(', ');
}
