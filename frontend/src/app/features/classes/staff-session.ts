import type { Signal } from '@angular/core';
import type { CurrentUser } from '../../api/types.gen';

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface StaffSession {
  readonly user: Signal<CurrentUser | null>;
  readonly isStaff: Signal<boolean>;
  refresh(): Promise<boolean>;
  refreshCsrfToken(): Promise<void>;
}
