import type { Role } from '../../api/types.gen';

export interface NavItem {
  readonly label: string;
  readonly path: string;
  readonly icon: string;
  /** Match the path exactly (the overview must not stay current on every office page). */
  readonly exact?: boolean;
}

export interface NavGroup {
  readonly heading: string;
  /** Hidden from users without this role (the API still enforces access). */
  readonly role?: Role;
  readonly items: readonly NavItem[];
}

/** Back-office side navigation (navigation.md §2). Slices add their entries here. */
export const OFFICE_NAV: readonly NavGroup[] = [
  {
    heading: 'Back office',
    items: [
      { label: 'Overview', path: '/office', icon: 'dashboard', exact: true },
      { label: 'Create a class', path: '/office/classes/new', icon: 'add_circle' },
    ],
  },
  { heading: 'Studio', role: 'ADMIN', items: [{ label: 'Staff accounts', path: '/office/staff', icon: 'group' }] },
  { heading: 'Public site', items: [{ label: 'View schedule', path: '/', icon: 'calendar_month', exact: true }] },
];
