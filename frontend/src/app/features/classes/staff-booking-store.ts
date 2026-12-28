import { Service, Signal, computed, inject } from '@angular/core';
import { searchCustomersResource } from '../../api/@angular/common.gen';
import { addToWaitlistForCustomer, bookForCustomer, getRoster } from '../../api/sdk.gen';
import type { Roster } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { textLength } from '../../shared/util/text-length';

/** The server asks for at least this many characters (AC-24.3). */
export const MIN_QUERY = 3;

export type StaffChange = 'book' | 'wait';

const key = (change: StaffChange, classId: string, customerId: string): string =>
  `staff-${change} ${classId} ${customerId}`;

/** Booking a seat or a waitlist place for a customer (SCR-14; US-24). Provided by the roster page. */
@Service({ autoProvided: false })
export class StaffBookingStore {
  readonly #lostAnswers = inject(LostAnswers);

  /** Active customers matching `query`; nothing is asked for below three characters. Call in an injection context. */
  search(query: Signal<string>) {
    const q = computed(() => query().trim());
    return searchCustomersResource(() => (textLength(q()) >= MIN_QUERY ? { query: { q: q() } } : undefined));
  }

  /** The class and who is booked on it, as they are now. */
  async read(classId: string): Promise<Roster> {
    const { data } = await unwrap(getRoster({ path: { classId } }));
    return data;
  }

  async book(classId: string, customerId: string): Promise<void> {
    await unwrap(bookForCustomer({ path: { classId }, body: { customerId } }));
  }

  /** Returns the place on the waitlist. */
  async wait(classId: string, customerId: string): Promise<number> {
    const { data } = await unwrap(addToWaitlistForCustomer({ path: { classId }, body: { customerId } }));
    // A success without a place in it can't be read: the list says what happened.
    if (typeof data?.position !== 'number') throw new ApiError(201, null);
    return data.position;
  }

  /** An earlier try got no answer and may still land. */
  unsure(userId: string, change: StaffChange, classId: string, customerId: string): boolean {
    return this.#lostAnswers.has(userId, key(change, classId, customerId));
  }

  remember(userId: string, change: StaffChange, classId: string, customerId: string, lost: boolean): void {
    this.#lostAnswers.set(userId, key(change, classId, customerId), lost);
  }
}
