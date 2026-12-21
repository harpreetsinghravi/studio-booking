import type { Role } from '../../api/types.gen';

export interface NavItem {
  readonly label: string;
  readonly path: string;
  readonly icon: string;
  /** Hide from users without this role (the API still enforces access). */
  readonly role?: Role;
}

/** Main navigation. Features add their entries here (≤ 7 per role). */
export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Home', path: '/home', icon: 'home' },
  { label: 'Users', path: '/admin/users', icon: 'group', role: 'ADMIN' },
];
