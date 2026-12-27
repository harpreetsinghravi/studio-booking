import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { joinWaitlist } from '../../api/sdk.gen';
import type { ClassDetails, MyClassState } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers, joinChange } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { ClassOnPage, Session, sameOffer } from './class-on-page';

/** Why a waitlist could not be joined. `seats`: there is a seat to book instead. */
export type JoinRefusal = 'seats' | 'closed' | 'started' | 'cancelled';

/** Where joining the waitlist from the class page stands (US-26). */
export type JoinPhase =
  | { readonly kind: 'idle' }
  /** `unsettled`: the request has gone, now or by an earlier press, and whether it joined isn't known yet. */
  | { readonly kind: 'sending'; readonly unsettled: boolean }
  | { readonly kind: 'joined'; readonly position: number | null }
  /** The answer was lost, and reading back found the place. */
  | { readonly kind: 'found'; readonly position: number | null }
  | { readonly kind: 'already'; readonly position: number | null }
  /** There is a seat of this person's: joining has no point. */
  | { readonly kind: 'booked' }
  /** `unsure`: an earlier press got no answer and may still have joined. */
  | { readonly kind: 'refused'; readonly reason: JoinRefusal; readonly unsure: boolean }
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly noAnswer: boolean;
    }
  /** Refused: too many joinings in an hour, or of this waitlist in a day (429, NFR-12). `retryAfter` in seconds. */
  | { readonly kind: 'limited'; readonly retryAfter: number | undefined; readonly unsure: boolean }
  /** `refused`: the press that met the other account added nobody. */
  | { readonly kind: 'switched'; readonly unsure: boolean; readonly refused: boolean }
  | { readonly kind: 'signed-out' }
  /** Nothing was sent: the time, title or price is no longer what the page showed. */
  | { readonly kind: 'changed'; readonly unsure: boolean };

/** What joining needs of the page's booking store: the person's state on this class, and the class. */
export interface OwnState {
  set(value: MyClassState): void;
  /** `undefined` when it can't be read; kept only while `userId` is still signed in. */
  readState(classId: string, userId: string): Promise<MyClassState | undefined>;
  refreshClass(classId: string): Promise<ClassDetails | 'deleted' | null>;
}

const IDLE: JoinPhase = { kind: 'idle' };
const PROGRESS_AFTER_MS = 500;

/** Joining the waitlist of the class on the page (SCR-02; US-26). Provided by the page. */
@Service({ autoProvided: false })
export class WaitlistJoinStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /** Call from an injection context. */
  open(classId: Signal<string>, page: ClassOnPage, session: Session, own: OwnState) {
    const userId = computed(() => session.user()?.id ?? null);
    const phase = linkedSignal<{ id: string; user: string | null }, JoinPhase>({
      source: () => ({ id: classId(), user: userId() }),
      computation: (now, previous) => {
        const before = previous?.source;
        if (!previous || before?.id !== now.id || !before.user || before.user === now.user) return IDLE;
        // Nothing was tried here: what the page says about another account is for booking to say.
        if (previous.value.kind === 'idle') return IDLE;
        const unsure = isUnsure(previous.value);
        if (now.user) return { kind: 'switched', unsure, refused: isRefusal(previous.value) };
        return unsure ? { kind: 'signed-out' } : IDLE;
      },
    });

    const send = async (): Promise<void> => {
      const last = phase();
      const user = session.user();
      if (last.kind === 'sending' || !user) return;
      const id = classId();
      const shown = page.value();
      const change = joinChange(id);
      const lost = isUnsure(last) || this.#lostAnswers.has(user.id, change);
      /** What is now known of the change, also when nobody is here to be told. */
      const remember = (unanswered: boolean) => this.#lostAnswers.set(user.id, change, unanswered);
      const left = () => this.#destroyRef.destroyed || classId() !== id;
      // Asked after every wait: nothing of one person is sent, kept or shown once another is signed in.
      const gone = () => left() || session.user()?.id !== user.id;
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread', noAnswer = false) =>
        phase.set({ kind: 'failed', problem, noAnswer });
      const refused = (reason: JoinRefusal) => phase.set({ kind: 'refused', reason, unsure: lost });
      /** The place or the seat the state shows, if it shows one. */
      const settledBy = (mine: MyClassState, kind: 'found' | 'already'): boolean => {
        if (mine.booking) phase.set({ kind: 'booked' });
        else if (mine.waitlistEntry) phase.set({ kind, position: mine.waitlistEntry.position ?? null });
        else return false;
        remember(false);
        return true;
      };

      phase.set({ kind: 'sending', unsettled: lost });

      const answered = await session.refresh();
      if (left()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      if (now?.id !== user.id) return phase.set({ kind: 'switched', unsure: lost, refused: true });
      if (!answered) return failed(lost ? 'unread' : 'failed');

      if (lost) {
        const mine = await own.readState(id, user.id);
        if (gone()) return;
        if (!mine) return failed('unread');
        if (settledBy(mine, 'found')) return;
      }

      const current = await own.refreshClass(id);
      if (gone()) return;
      // The page is about to say "Class not found".
      if (current === 'deleted') return phase.set(IDLE);
      if (!current) return failed(lost ? 'unknown' : 'failed');
      if (current.status === 'CANCELLED') return refused('cancelled');
      if (current.started) return refused('started');
      // What is joined is what the person has seen.
      if (shown && !sameOffer(shown, current)) return phase.set({ kind: 'changed', unsure: lost });
      if (!current.waitlistOpen) return refused(current.availability === 'AVAILABLE' ? 'seats' : 'closed');

      /** This request added nobody; an earlier one without an answer still may have. */
      const notAdded = (problem: 'failed' | 'busy') => failed(lost ? 'unknown' : problem);
      phase.set({ kind: 'sending', unsettled: true });
      // Unanswered until answered: the page can be left meanwhile.
      remember(true);
      try {
        // The account the page was showing when the button was pressed, never whoever is signed in by now (ADR-009).
        const { data } = await unwrap(joinWaitlist({ body: { classId: id }, headers: { 'X-Account-Id': user.id } }));
        // A success without the place in it can't be read: the person's own state says what happened.
        if (!data) throw new ApiError(201, null);
        remember(false);
        if (gone()) return;
        own.set({ classId: id, booking: null, waitlistEntry: data });
        phase.set({ kind: 'joined', position: data.position ?? null });
      } catch (error) {
        // A refusal settles this request, never an earlier one.
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) remember(lost);
        // Not yet `gone()`: a 409 for another account is said also when the change of person is already known.
        if (!(error instanceof ApiError && error.isDifferentAccount) && gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (error.isDifferentAccount) {
          if (left()) return;
          // This press added nobody: a change of person found now must not leave it in doubt.
          phase.set({ kind: 'sending', unsettled: lost });
          const known = await session.refresh();
          if (left()) return;
          const signedIn = session.user();
          if (known && !signedIn) {
            if (lost) return phase.set({ kind: 'signed-out' });
            await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
            return;
          }
          if (signedIn?.id !== user.id || signedIn.role !== user.role) {
            phase.set({ kind: 'switched', unsure: lost, refused: true });
          } else {
            notAdded('failed');
            // Kept only if it is still this person's (ADR-009).
            await own.readState(id, user.id);
          }
          await own.refreshClass(id);
          return;
        }
        if (error.isRateLimited) {
          return phase.set({ kind: 'limited', retryAfter: error.retryAfter, unsure: lost });
        }
        if (isBusy(error)) return notAdded('busy');
        if (isOutcomeUnknown(error)) {
          const noAnswer = error.status === 0;
          const mine = await own.readState(id, user.id);
          if (gone()) return;
          if (!mine) return failed('unread', noAnswer);
          if (!settledBy(mine, 'found')) failed('unknown', noAnswer);
          return;
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return phase.set(IDLE);
        const slug = error.problem?.type.split('/').pop();
        if (slug === 'already-waiting' || slug === 'already-booked') {
          const mine = await own.readState(id, user.id);
          if (gone()) return;
          if (!mine || !settledBy(mine, 'already')) {
            phase.set(slug === 'already-booked' ? { kind: 'booked' } : { kind: 'already', position: null });
          }
          await own.refreshClass(id);
          return;
        }
        const reason = slug ? REFUSALS[slug] : undefined;
        if (reason) {
          refused(reason);
          // The refusal is the newest word on the class: nothing on the page contradicts it, also if the read fails.
          page.update((value) => value && { ...value, ...REFUSED_FACTS[reason] });
          await own.refreshClass(id);
          return;
        }
        if (error.status === 404) {
          page.reload();
          return phase.set(IDLE);
        }
        if (error.status === 403 && !error.isCsrfRefusal) {
          // Not a customer any more: someone else has signed in between the check above and this request.
          await session.refresh();
          const signedIn = session.user();
          if (left() || !signedIn) return;
          const changed = signedIn.id !== user.id || signedIn.role !== user.role;
          return changed ? phase.set({ kind: 'switched', unsure: lost, refused: true }) : notAdded('failed');
        }
        if (error.isCsrfRefusal) await session.refreshCsrfToken();
        if (!gone()) notAdded('failed');
      }
    };

    return {
      phase: phase.asReadonly(),
      join: async (): Promise<void> => {
        if (phase().kind === 'sending') return;
        // Only when it takes a moment, and taken back at the end.
        let announced = false;
        const progress = setTimeout(() => {
          if (this.#destroyRef.destroyed || phase().kind !== 'sending') return;
          announced = true;
          void this.#announcer.announce('Joining the waitlist…', 'polite');
        }, PROGRESS_AFTER_MS);
        try {
          await this.#actions.during(send);
        } finally {
          clearTimeout(progress);
          if (announced) void this.#announcer.announce('', 'polite');
        }
      },
      /** What an attempt said no longer holds, e.g. the place has been given up since. */
      reset: (): void => {
        if (phase().kind !== 'sending') phase.set(IDLE);
      },
    };
  }
}

const REFUSALS: Partial<Record<string, JoinRefusal>> = {
  'seats-available': 'seats',
  'waitlist-closed': 'closed',
  'class-started': 'started',
  'class-cancelled': 'cancelled',
};

const REFUSED_FACTS: Record<JoinRefusal, Partial<ClassDetails>> = {
  seats: { seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false },
  closed: { waitlistOpen: false },
  started: { started: true, waitlistOpen: false },
  cancelled: { status: 'CANCELLED', availability: 'CANCELLED', waitlistOpen: false },
};

/** Whether this is a press that added nobody, as against one that found or made a place or a seat. */
function isRefusal(phase: JoinPhase): boolean {
  if (phase.kind === 'switched') return phase.refused;
  return ['sending', 'refused', 'limited', 'failed', 'changed'].includes(phase.kind);
}

/** Whether this phase leaves it unknown that the person is on the waitlist. */
function isUnsure(phase: JoinPhase): boolean {
  if (phase.kind === 'sending') return phase.unsettled;
  if (phase.kind === 'changed' || phase.kind === 'refused' || phase.kind === 'limited') return phase.unsure;
  return phase.kind === 'failed' && (phase.problem === 'unknown' || phase.problem === 'unread');
}
