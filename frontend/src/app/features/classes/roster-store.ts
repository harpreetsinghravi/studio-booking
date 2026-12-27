import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { getRosterResource } from '../../api/@angular/common.gen';
import { cancelBookingForCustomer, getRoster } from '../../api/sdk.gen';
import type { Roster, RosterBooking } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import type { StaffSession } from './staff-session';

/** Where the staff's cancelling of one customer's booking stands (US-23). */
export type StaffCancelOutcome =
  | { readonly kind: 'sending'; readonly unsettled: boolean }
  /** `checked`: no answer came back at first, and reading the roster showed the booking gone. */
  | { readonly kind: 'cancelled'; readonly checked: boolean }
  /** Read before sending: it had been cancelled already, by the customer or a colleague. */
  | { readonly kind: 'already' }
  /** `unsure`, here and below: an earlier press got no answer and may still land. */
  | { readonly kind: 'started'; readonly unsure: boolean }
  /** Nothing was sent: the class is no longer what the question named. */
  | { readonly kind: 'changed'; readonly unsure: boolean }
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly noAnswer: boolean;
    }
  | { readonly kind: 'switched'; readonly unsure: boolean };

export type StaffCancelState = StaffCancelOutcome & { readonly bookingId: string; readonly name: string };

/** What the question was about: the row, and the class it named. */
export interface ShownBooking {
  readonly bookingId: string;
  readonly name: string;
  readonly title: string;
  readonly startAt: string;
}

const PROGRESS_AFTER_MS = 500;

/** One class's roster (SCR-13; US-22) and the cancellations made from it (US-23). Provided by the page. */
@Service({ autoProvided: false })
export class RosterStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /** Call from an injection context. */
  open(classId: Signal<string>, session: StaffSession) {
    const userId = computed(() => session.user()?.id ?? null);
    const roster = getRosterResource(() => (session.isStaff() ? { path: { classId: classId() } } : undefined));
    const state = linkedSignal<{ id: string; user: string | null; staff: boolean }, StaffCancelState | null>({
      source: () => ({ id: classId(), user: userId(), staff: session.isStaff() }),
      computation: (now, previous) => {
        const before = previous?.source;
        const value = previous?.value;
        // Whoever isn't staff is shown nothing of it: it names a customer.
        if (!value || !before || before.id !== now.id || !now.staff) return null;
        if (before.user === now.user || value.kind === 'switched') return value;
        // Another staff member. A settled outcome was the other's: it is dropped. What may still be under way is said.
        const unsure = isUnsure(value);
        if (value.kind !== 'sending' && !unsure) return null;
        const { bookingId, name } = value;
        return { kind: 'switched', unsure, bookingId, name };
      },
    });

    const send = async (shown: ShownBooking, askedBy: string): Promise<void> => {
      const last = state();
      if (last?.kind === 'sending') return;
      const user = session.user();
      const { bookingId, name } = shown;
      if (!user || user.id !== askedBy) {
        const unsure = this.#lostAnswers.has(askedBy, `cancel-for ${bookingId}`);
        if (session.isStaff()) state.set({ kind: 'switched', unsure, bookingId, name });
        return;
      }
      const id = classId();
      const change = `cancel-for ${bookingId}`;
      const lost = this.#lostAnswers.has(user.id, change);
      /** What is now known of the change, also when nobody is here to be told. */
      const remember = (unanswered: boolean) => this.#lostAnswers.set(user.id, change, unanswered);
      const left = () => this.#destroyRef.destroyed || classId() !== id;
      // Then the outcome is already `switched` (or nothing), by the linkedSignal above.
      const gone = () => left() || session.user()?.id !== user.id;
      const set = (outcome: StaffCancelOutcome) =>
        state.set(session.isStaff() ? { ...outcome, bookingId, name } : null);
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread', noAnswer = false) =>
        set({ kind: 'failed', problem, noAnswer });
      /** The roster as it is now, shown at once; `undefined` when it can't be read. */
      const read = async (): Promise<Roster | undefined> => {
        try {
          const { data } = await unwrap(getRoster({ path: { classId: id } }));
          if (!gone()) roster.set(data);
          return data;
        } catch {
          return undefined;
        }
      };
      const listed = (data: Roster) => data.bookings.some((booking) => booking.bookingId === bookingId);
      const drop = () =>
        roster.update(
          (data) =>
            data && {
              ...data,
              classInfo: { ...data.classInfo, confirmedCount: data.bookings.length - (listed(data) ? 1 : 0) },
              bookings: data.bookings.filter((booking: RosterBooking) => booking.bookingId !== bookingId),
            },
        );

      set({ kind: 'sending', unsettled: lost });

      const answered = await session.refresh();
      if (left()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      if (now?.id !== user.id) return set({ kind: 'switched', unsure: lost });
      if (!answered) return failed(lost ? 'unread' : 'failed');

      const before = await read();
      if (gone()) return;
      if (!before) return failed(lost ? 'unread' : 'failed');
      // A cancelled class lists whom it took with it (FR-67): such a booking is over, and nothing is sent for it.
      const over = (data: Roster) => !listed(data) || data.classInfo.status === 'CANCELLED';
      if (!listed(before)) {
        remember(false);
        return set(lost ? { kind: 'cancelled', checked: true } : { kind: 'already' });
      }
      if (over(before)) {
        remember(false);
        return set({ kind: 'already' });
      }
      if (before.classInfo.started) return set({ kind: 'started', unsure: lost });
      if (before.classInfo.title !== shown.title || before.classInfo.startAt !== shown.startAt) {
        return set({ kind: 'changed', unsure: lost });
      }

      /** This request did nothing; an earlier one without an answer still may have. */
      const refused = (problem: 'failed' | 'busy') => failed(lost ? 'unknown' : problem);
      set({ kind: 'sending', unsettled: true });
      // Unanswered until answered: the page can be left meanwhile.
      remember(true);
      try {
        await unwrap(cancelBookingForCustomer({ path: { bookingId } }));
        remember(false);
        if (gone()) return;
        drop();
        set({ kind: 'cancelled', checked: false });
        // The rest of the roster is brought up to date behind the outcome, which doesn't wait for it.
        void read();
      } catch (error) {
        // A refusal settles this request, never an earlier one.
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) remember(lost);
        if (gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (isBusy(error)) return refused('busy');
        if (isOutcomeUnknown(error)) {
          const noAnswer = error.status === 0;
          const found = await read();
          if (gone()) return;
          if (!found) return failed('unread', noAnswer);
          if (!over(found)) return failed('unknown', noAnswer);
          remember(false);
          return set(listed(found) ? { kind: 'already' } : { kind: 'cancelled', checked: true });
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return state.set(null);
        const slug = error.problem?.type.split('/').pop();
        if (slug === 'class-started') {
          set({ kind: 'started', unsure: lost });
          void read();
          return;
        }
        if (slug === 'booking-not-confirmed' || error.status === 404) {
          remember(false);
          drop();
          set({ kind: 'already' });
          void read();
          return;
        }
        // Not staff any more: the interceptor shows the refused page.
        if (error.status === 403 && !error.isCsrfRefusal) return state.set(null);
        if (error.isCsrfRefusal) await session.refreshCsrfToken();
        if (!gone()) refused('failed');
      }
    };

    return {
      roster,
      /** The roster as it is now; the page decides whether to take it over. */
      peek: async (id: string): Promise<Roster> => (await unwrap(getRoster({ path: { classId: id } }))).data,
      state: state.asReadonly(),
      /** What was said about a booking no longer holds, e.g. the whole class has been cancelled since. */
      clear: (): void => {
        if (state()?.kind !== 'sending') state.set(null);
      },
      cancel: async (shown: ShownBooking, askedBy: string): Promise<void> => {
        if (state()?.kind === 'sending') return;
        let announced = false;
        const progress = setTimeout(() => {
          if (this.#destroyRef.destroyed || state()?.kind !== 'sending') return;
          announced = true;
          void this.#announcer.announce('Cancelling the booking…', 'polite');
        }, PROGRESS_AFTER_MS);
        try {
          await this.#actions.during(() => send(shown, askedBy));
          // Another member of staff has signed in: the message points to the list, which is read for them.
          if (state()?.kind === 'switched') roster.reload();
        } finally {
          clearTimeout(progress);
          if (announced) void this.#announcer.announce('', 'polite');
        }
      },
    };
  }
}

function isUnsure(state: StaffCancelOutcome): boolean {
  if (state.kind === 'sending') return state.unsettled;
  if (state.kind === 'switched' || state.kind === 'changed' || state.kind === 'started') return state.unsure;
  return state.kind === 'failed' && (state.problem === 'unknown' || state.problem === 'unread');
}
