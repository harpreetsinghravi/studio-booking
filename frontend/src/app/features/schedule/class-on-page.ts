import type { Signal } from '@angular/core';
import type { ClassDetails, CurrentUser } from '../../api/types.gen';

/** The part of the page's class resource that booking brings up to date. */
export interface ClassOnPage {
  value(): ClassDetails | undefined;
  set(value: ClassDetails): void;
  update(change: (value: ClassDetails | undefined) => ClassDetails | undefined): void;
  reload(): boolean;
}

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface Session {
  readonly user: Signal<CurrentUser | null>;
  readonly isCustomer: Signal<boolean>;
  refresh(): Promise<boolean>;
  refreshCsrfToken(): Promise<void>;
}

/** Whether the class is still what somebody decided to book or join: which class, when, and for how much. */
export function sameOffer(shown: ClassDetails, now: ClassDetails): boolean {
  return (
    shown.title === now.title &&
    shown.startAt === now.startAt &&
    shown.endAt === now.endAt &&
    shown.priceUsd === now.priceUsd
  );
}
