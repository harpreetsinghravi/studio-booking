import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { getMyWaitlistEntry, leaveWaitlist } from '../../api/sdk.gen';
import type { MyWaitlistEntry } from '../../api/types.gen';
import { ActionsUnderWay } from '../auth/actions-under-way';
import { ApiError, unwrap } from '../http/api-error';
import { LostAnswers } from '../http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../http/outcome';
import type { CancelSession } from './cancel-session';

/** Where the leaving of one waitlist stands (US-27). */
export type LeaveOutcome =
  /** `unsettled`: the request has gone, now or with an earlier press, and whether it left isn't known yet. */
  | { readonly kind: 'sending'; readonly unsettled: boolean }
  /** `checked`: no answer came back at first, and reading the place showed it given up. */
  | { readonly kind: 'left'; readonly checked: boolean }
  /** Read before sending: this customer had left already (another tab or device). */
  | { readonly kind: 'already' }
  /** A seat came free first: the person is booked, and there is no place left to give up. */
  | { readonly kind: 'promoted' }
  /** The place has ended some other way (the waitlist closed, or the class was cancelled). */
  | { readonly kind: 'ended' }
  /** Nothing was sent now: the place in the queue isn't the one the question named. `unsure`: an earlier press may still land. */
  | { readonly kind: 'moved'; readonly unsure: boolean }
  /** Nothing was sent now: the class is no longer what the question named. */
  | { readonly kind: 'changed'; readonly unsure: boolean }
  | { readonly kind: 'gone' }
  /**
   * `failed`: nothing changed. `busy`: the same, the server gave up waiting. `unknown`: no answer, and the place still
   * reads as waiting. `unread`: no answer, and it couldn't be checked either.
   */
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly noAnswer: boolean;
    }
  /** `refused`: the press that met the other account changed nothing. */
  | { readonly kind: 'switched'; readonly unsure: boolean; readonly refused: boolean }
  | { readonly kind: 'signed-out' };

/** An outcome and the place as it was last read. */
export type LeaveState = LeaveOutcome & { readonly entry: MyWaitlistEntry };

const PROGRESS_AFTER_MS = 500;

/**
 * Leaving a waitlist, from My bookings (SCR-08) and the class page (SCR-02). Before anything is sent, who is signed in
 * and the place are read again, so that nothing is sent for somebody else, nothing but what was shown is given up, and a
 * request whose answer was lost is never repeated blindly.
 */
@Service({ autoProvided: false })
export class LeaveWaitlistStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /**
   * Call from an injection context. `scope`: what the outcome belongs to; a change forgets it. `discard`: as for
   * cancelling a booking.
   */
  open(session: CancelSession, scope: Signal<string>, discard: () => void = () => undefined) {
    const userId = computed(() => session.user()?.id ?? null);
    const state = linkedSignal<{ scope: string; user: string | null }, LeaveState | null>({
      source: () => ({ scope: scope(), user: userId() }),
      computation: (now, previous) => {
        const before = previous?.source;
        const value = previous?.value;
        if (!value || !before || before.scope !== now.scope) return null;
        if (!before.user || before.user === now.user) return value;
        const unsure = isUnsure(value);
        if (now.user) return { kind: 'switched', unsure, refused: isRefusal(value), entry: value.entry };
        return unsure ? { kind: 'signed-out', entry: value.entry } : null;
      },
    });

    const send = async (shown: MyWaitlistEntry, askedBy: string): Promise<void> => {
      const last = state();
      if (last?.kind === 'sending') return;
      const user = session.user();
      if (!user || user.id !== askedBy) {
        const unsure = this.#lostAnswers.has(askedBy, `leave ${shown.id}`);
        if (user) state.set({ kind: 'switched', unsure, refused: true, entry: shown });
        return;
      }
      const at = scope();
      const change = `leave ${shown.id}`;
      const lost = this.#lostAnswers.has(user.id, change);
      /** What is now known of the change, also when nobody is here to be told. */
      const remember = (unanswered: boolean) => this.#lostAnswers.set(user.id, change, unanswered);
      const left = () => this.#destroyRef.destroyed || scope() !== at;
      // Then the outcome is already `switched` (or nothing), by the linkedSignal above.
      const gone = () => left() || session.user()?.id !== user.id;
      const set = (outcome: LeaveOutcome, entry = shown) => state.set({ ...outcome, entry });
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread', noAnswer = false) =>
        set({ kind: 'failed', problem, noAnswer });
      /** `undefined`: it couldn't be read. `null`: there is no such place (of this person). */
      const peek = async (): Promise<MyWaitlistEntry | null | undefined> => {
        try {
          return (await unwrap(getMyWaitlistEntry({ path: { entryId: shown.id } }))).data;
        } catch (error) {
          return error instanceof ApiError && error.status === 404 ? null : undefined;
        }
      };
      /** A read-back is trusted only if the same person is still signed in after it (ADR-009). */
      const readBack = async (): Promise<MyWaitlistEntry | null | undefined> => {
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
        if (over === 'left') return set(lost ? { kind: 'left', checked: true } : { kind: 'already' }, before);
        return set({ kind: over }, before);
      }
      if (!sameClass(shown, before)) return set({ kind: 'changed', unsure: lost }, before);
      // Somebody who is next may think twice about what somebody third would give up.
      if (before.position !== shown.position) return set({ kind: 'moved', unsure: lost }, before);

      /** This request did nothing; an earlier one without an answer still may (N7). */
      const refused = (problem: 'failed' | 'busy') => failed(lost ? 'unknown' : problem);
      set({ kind: 'sending', unsettled: true }, before);
      // Unanswered until answered: the page can be left meanwhile.
      remember(true);
      try {
        // The account the question was asked of, never whoever is signed in by now (ADR-009).
        const { data } = await unwrap(
          leaveWaitlist({ path: { entryId: shown.id }, headers: { 'X-Account-Id': askedBy } }),
        );
        remember(false);
        if (gone()) return;
        set({ kind: 'left', checked: false }, data);
      } catch (error) {
        // A refusal settles this request, never an earlier one.
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) remember(lost);
        // Not yet `gone()`: a 409 for another account is said also when the change of person is already known.
        if (!(error instanceof ApiError && error.isDifferentAccount) && gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (isBusy(error)) return refused('busy');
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
        const slug = error.problem?.type.split('/').pop();
        // Ended meanwhile, most likely by being given a seat: what happened is read, never guessed.
        if (isOutcomeUnknown(error) || slug === 'entry-not-waiting') {
          const noAnswer = error.status === 0;
          const found = await readBack();
          if (gone()) return;
          if (!found) return failed('unread', noAnswer);
          const result = ended(found);
          if (!result) return failed('unknown', noAnswer);
          remember(false);
          if (result === 'left') return set({ kind: 'left', checked: isOutcomeUnknown(error) }, found);
          return set({ kind: result }, found);
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return state.set(null);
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
      /** `askedBy`: who was signed in when the question was asked. `shown`: the place it asked about. */
      leave: async (shown: MyWaitlistEntry, askedBy: string): Promise<void> => {
        if (state()?.kind === 'sending') return;
        // Said only when it takes a moment, and taken back at the end: an outcome is never followed by "Leaving".
        let announced = false;
        const progress = setTimeout(() => {
          if (this.#destroyRef.destroyed || state()?.kind !== 'sending') return;
          announced = true;
          void this.#announcer.announce('Leaving the waitlist…', 'polite');
        }, PROGRESS_AFTER_MS);
        try {
          await this.#actions.during(() => send(shown, askedBy));
        } finally {
          clearTimeout(progress);
          if (announced) void this.#announcer.announce('', 'polite');
        }
      },
      /** The seat that ended the place has been given up since: nobody is told that they have it. */
      seatGone: (): void => {
        const now = state();
        if (now?.kind === 'promoted') state.set({ kind: 'ended', entry: now.entry });
      },
      clear: (): void => {
        if (state()?.kind !== 'sending') state.set(null);
      },
    };
  }
}

/** Why a place is no longer one to leave, or null while it is waiting. */
function ended(entry: MyWaitlistEntry): 'left' | 'promoted' | 'ended' | null {
  if (entry.status === 'WAITING') return null;
  if (entry.status === 'LEFT') return 'left';
  return entry.status === 'PROMOTED' ? 'promoted' : 'ended';
}

/** What the question named: the class and when it is. */
function sameClass(shown: MyWaitlistEntry, now: MyWaitlistEntry): boolean {
  const { title, startAt, endAt } = shown.classInfo;
  return title === now.classInfo.title && startAt === now.classInfo.startAt && endAt === now.classInfo.endAt;
}

/** Whether this is a press that did not give the place up. */
function isRefusal(state: LeaveOutcome): boolean {
  if (state.kind === 'switched') return state.refused;
  return ['sending', 'failed', 'moved', 'changed'].includes(state.kind);
}

/** Whether this leaves it unknown that the place was given up. */
function isUnsure(state: LeaveOutcome): boolean {
  if (state.kind === 'sending') return state.unsettled;
  if (state.kind === 'switched' || state.kind === 'moved' || state.kind === 'changed') return state.unsure;
  return state.kind === 'failed' && (state.problem === 'unknown' || state.problem === 'unread');
}
