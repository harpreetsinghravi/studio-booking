import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { cancelMyBooking, getMyBooking } from '../../api/sdk.gen';
import type { MyBooking } from '../../api/types.gen';
import { ActionsUnderWay } from '../auth/actions-under-way';
import { ApiError, unwrap } from '../http/api-error';
import { LostAnswers } from '../http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../http/outcome';
import type { CancelSession } from './cancel-session';

/** Where the cancelling of one booking stands (US-21). */
export type CancelOutcome =
  /** `unsettled`: the request has gone, now or with an earlier press, and whether it cancelled isn't known yet. */
  | { readonly kind: 'sending'; readonly unsettled: boolean }
  /** `checked`: no answer came back at first, and reading the booking showed it cancelled. */
  | { readonly kind: 'cancelled'; readonly checked: boolean }
  /** Read before sending: this customer had cancelled it already (another tab or device). */
  | { readonly kind: 'already' }
  | { readonly kind: 'by-studio' }
  /** The server says it is cancelled already (not by this customer), and by whom couldn't be read. */
  | { readonly kind: 'not-confirmed' }
  | { readonly kind: 'class-cancelled' }
  /** `unsure`, here and below: an earlier press got no answer and may still land. */
  | { readonly kind: 'too-late'; readonly studioPhone: string | null; readonly unsure: boolean }
  | { readonly kind: 'started'; readonly unsure: boolean }
  /** Nothing was sent: the class is no longer what the person was asked about. */
  | { readonly kind: 'changed'; readonly unsure: boolean }
  | { readonly kind: 'gone' }
  /**
   * `failed`: nothing was cancelled. `busy`: the same, the server gave up waiting. `unknown`: no answer, and the booking
   * still reads as booked. `unread`: no answer, and it couldn't be checked either.
   */
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly noAnswer: boolean;
    }
  /** `refused`: the press that met the other account cancelled nothing. */
  | { readonly kind: 'switched'; readonly unsure: boolean; readonly refused: boolean }
  | { readonly kind: 'signed-out' };

/** An outcome and the booking as it was last read. */
export type CancelState = CancelOutcome & { readonly booking: MyBooking };

const PROGRESS_AFTER_MS = 500;

/**
 * Cancelling one's own booking, from My bookings (SCR-08) and the class page (SCR-02). Before anything is sent, who is
 * signed in and the booking are read again, so that nothing is sent for somebody else, nothing but what was shown is
 * cancelled, and a request whose answer was lost is never repeated blindly. After every wait the same person must still
 * be signed in, or nothing more is sent, kept or shown.
 */
@Service({ autoProvided: false })
export class CancelBookingStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /**
   * Call from an injection context. `scope`: what the outcome belongs to; a change forgets it. `discard`: the server
   * refused the account the page was showing and the same one is signed in again: the page reads its data anew
   * (another person's is read anew by itself).
   */
  open(session: CancelSession, scope: Signal<string>, discard: () => void = () => undefined) {
    const userId = computed(() => session.user()?.id ?? null);
    const state = linkedSignal<{ scope: string; user: string | null }, CancelState | null>({
      source: () => ({ scope: scope(), user: userId() }),
      computation: (now, previous) => {
        const before = previous?.source;
        const value = previous?.value;
        if (!value || !before || before.scope !== now.scope) return null;
        if (!before.user || before.user === now.user) return value;
        const unsure = isUnsure(value);
        if (now.user) return { kind: 'switched', unsure, refused: isRefusal(value), booking: value.booking };
        return unsure ? { kind: 'signed-out', booking: value.booking } : null;
      },
    });

    const send = async (shown: MyBooking, askedBy: string): Promise<void> => {
      const last = state();
      if (last?.kind === 'sending') return;
      const user = session.user();
      // Somebody else has signed in while the question was open: nothing is sent.
      if (!user || user.id !== askedBy) {
        const unsure = this.#lostAnswers.has(askedBy, `cancel-booking ${shown.id}`);
        if (user) state.set({ kind: 'switched', unsure, refused: true, booking: shown });
        return;
      }
      const at = scope();
      const change = `cancel-booking ${shown.id}`;
      const lost = this.#lostAnswers.has(user.id, change);
      /** What is now known of the change, also when nobody is here to be told. */
      const remember = (unanswered: boolean) => this.#lostAnswers.set(user.id, change, unanswered);
      const left = () => this.#destroyRef.destroyed || scope() !== at;
      // Then the outcome is already `switched` (or nothing), by the linkedSignal above.
      const gone = () => left() || session.user()?.id !== user.id;
      const set = (outcome: CancelOutcome, booking = shown) => state.set({ ...outcome, booking });
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread', noAnswer = false) =>
        set({ kind: 'failed', problem, noAnswer });
      /** `undefined`: it couldn't be read. `null`: there is no such booking (of this person). */
      const peek = async (): Promise<MyBooking | null | undefined> => {
        try {
          return (await unwrap(getMyBooking({ path: { bookingId: shown.id } }))).data;
        } catch (error) {
          return error instanceof ApiError && error.status === 404 ? null : undefined;
        }
      };
      /** A read-back is trusted only if the same person is still signed in after it (ADR-009). */
      const readBack = async (): Promise<MyBooking | null | undefined> => {
        const found = await peek();
        return (await session.refresh()) ? found : undefined;
      };

      set({ kind: 'sending', unsettled: lost });

      const answered = await session.refresh();
      if (left()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      if (now?.id !== user.id) return set({ kind: 'switched', unsure: lost, refused: true });
      if (!answered) return failed(lost ? 'unread' : 'failed');

      const before = await (lost ? readBack() : peek());
      if (gone()) return;
      if (before === undefined) return failed(lost ? 'unread' : 'failed');
      if (before === null) {
        // Also what another account gets, signed in since the check above: asked again before it is believed (ADR-009).
        // A lost press's read has asked already.
        const known = lost || (await session.refresh());
        if (gone()) return;
        if (!known) return failed('failed');
        remember(false);
        return set({ kind: 'gone' });
      }
      const over = ended(before);
      if (over) {
        remember(false);
        if (over === 'by-customer')
          return set(lost ? { kind: 'cancelled', checked: true } : { kind: 'already' }, before);
        return set({ kind: over }, before);
      }
      if (!sameClass(shown, before)) return set({ kind: 'changed', unsure: lost }, before);

      /** This request did nothing; an earlier one without an answer still may have. */
      const refused = (problem: 'failed' | 'busy') => failed(lost ? 'unknown' : problem);
      set({ kind: 'sending', unsettled: true }, before);
      // Unanswered until answered: the page can be left meanwhile.
      remember(true);
      try {
        // The account the question was asked of, never whoever is signed in by now (ADR-009).
        const { data } = await unwrap(
          cancelMyBooking({ path: { bookingId: shown.id }, headers: { 'X-Account-Id': askedBy } }),
        );
        remember(false);
        if (gone()) return;
        set({ kind: 'cancelled', checked: false }, data);
      } catch (error) {
        // A refusal settles this request, never an earlier one.
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) remember(lost);
        // Not yet `gone()`: a 409 for another account is said also when the change of person is already known.
        if (!(error instanceof ApiError && error.isDifferentAccount) && gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (error.isDifferentAccount) {
          if (left()) return;
          // This press did nothing: a change of person found now must not leave it in doubt.
          set({ kind: 'sending', unsettled: lost }, before);
          const known = await session.refresh();
          if (left()) return;
          const signedIn = session.user();
          if (known && !signedIn) {
            if (lost) return set({ kind: 'signed-out' }, before);
            await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
            return;
          }
          if (signedIn?.id !== user.id) return set({ kind: 'switched', unsure: lost, refused: true }, before);
          refused('failed');
          return discard();
        }
        if (isBusy(error)) return refused('busy');
        if (isOutcomeUnknown(error)) {
          const noAnswer = error.status === 0;
          const found = await readBack();
          if (gone()) return;
          if (!found) return failed('unread', noAnswer);
          const result = ended(found);
          if (!result) return failed('unknown', noAnswer);
          remember(false);
          return set(result === 'by-customer' ? { kind: 'cancelled', checked: true } : { kind: result }, found);
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return state.set(null);
        const slug = error.problem?.type.split('/').pop();
        if (slug === 'too-late-to-cancel') {
          // The refusal is the newest word on this booking: nothing goes on offering to cancel it.
          return set(
            { kind: 'too-late', studioPhone: error.problem?.studioPhone ?? null, unsure: lost },
            { ...before, cancellableOnline: false },
          );
        }
        if (slug === 'class-started') {
          return set({ kind: 'started', unsure: lost }, { ...before, cancellableOnline: false });
        }
        // Cancelled already by the other side: a settled answer, never one to try again.
        if (slug === 'booking-not-confirmed') {
          const found = await readBack();
          if (gone()) return;
          const result = found && ended(found);
          remember(false);
          if (!result) return set({ kind: 'not-confirmed' }, before);
          return set({ kind: result === 'by-customer' ? 'already' : result }, found);
        }
        if (error.status === 404) return set({ kind: 'gone' });
        if (error.status === 403 && !error.isCsrfRefusal) {
          // Not a customer any more: somebody else signed in between the check above and this request.
          await session.refresh();
          const signedIn = session.user();
          if (left() || !signedIn) return;
          return signedIn.id !== user.id ? set({ kind: 'switched', unsure: lost, refused: true }) : refused('failed');
        }
        if (error.isCsrfRefusal) await session.refreshCsrfToken();
        if (!gone()) refused('failed');
      }
    };

    return {
      state: state.asReadonly(),
      /** `askedBy`: who was signed in when the question was asked. `shown`: the booking it asked about. */
      cancel: async (shown: MyBooking, askedBy: string): Promise<void> => {
        if (state()?.kind === 'sending') return;
        // Said only when it takes a moment, and taken back at the end: an outcome is never followed by "Cancelling".
        let announced = false;
        const progress = setTimeout(() => {
          if (this.#destroyRef.destroyed || state()?.kind !== 'sending') return;
          announced = true;
          void this.#announcer.announce('Cancelling your booking…', 'polite');
        }, PROGRESS_AFTER_MS);
        try {
          await this.#actions.during(() => send(shown, askedBy));
        } finally {
          clearTimeout(progress);
          if (announced) void this.#announcer.announce('', 'polite');
        }
      },
      clear: (): void => {
        if (state()?.kind !== 'sending') state.set(null);
      },
    };
  }
}

/** Why a booking is no longer one to cancel, or null while it is. */
function ended(booking: MyBooking): 'by-customer' | 'by-studio' | 'class-cancelled' | null {
  if (booking.status === 'CANCELLED_BY_STUDIO' || booking.classInfo.status === 'CANCELLED') return 'class-cancelled';
  if (booking.status === 'CANCELLED_BY_CUSTOMER') return 'by-customer';
  return booking.status === 'CANCELLED_BY_STAFF' ? 'by-studio' : null;
}

/** What the question named: the class and when it is. */
function sameClass(shown: MyBooking, now: MyBooking): boolean {
  const { title, startAt, endAt } = shown.classInfo;
  return title === now.classInfo.title && startAt === now.classInfo.startAt && endAt === now.classInfo.endAt;
}

/** Whether this is a press that did not cancel, as against an outcome that found or made the booking cancelled. */
function isRefusal(state: CancelOutcome): boolean {
  if (state.kind === 'switched') return state.refused;
  return ['sending', 'failed', 'too-late', 'started', 'changed'].includes(state.kind);
}

/** Whether this leaves it unknown that the booking was cancelled. */
function isUnsure(state: CancelOutcome): boolean {
  if (state.kind === 'sending') return state.unsettled;
  if (state.kind === 'switched' || state.kind === 'changed') return state.unsure;
  if (state.kind === 'too-late' || state.kind === 'started') return state.unsure;
  return state.kind === 'failed' && (state.problem === 'unknown' || state.problem === 'unread');
}
