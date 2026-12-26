import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, effect, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { getMyClassStateResource } from '../../api/@angular/common.gen';
import { createMyBooking, getClassDetails, getMyClassState } from '../../api/sdk.gen';
import type { ClassDetails, MyBooking, MyClassState } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers, bookChange, joinChange } from '../../core/http/lost-answers';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { ClassOnPage, Session, sameOffer } from './class-on-page';

/**
 * Where a booking made from the class page stands. `confirmed` marks that the person has already answered the
 * "can't be cancelled online" question (FR-32), so that a retry doesn't ask it again.
 */
export type BookingPhase =
  | { readonly kind: 'idle' }
  /** `unsure`: an earlier press got no answer, so the booking is read back before anything is sent (R9). */
  | { readonly kind: 'confirming'; readonly unsure: boolean }
  /** `unsettled`: the booking has been sent, now or by an earlier press, and whether it booked isn't known yet. */
  | { readonly kind: 'sending'; readonly confirmed: boolean; readonly unsettled: boolean }
  /** `email` is where the confirmation goes. */
  | { readonly kind: 'booked'; readonly email: string }
  /** The answer was lost, and reading back found the booking. */
  | { readonly kind: 'found' }
  | { readonly kind: 'already' }
  /** Refused: this person is on the waitlist, and seats are not booked past it (RULE-07). */
  | { readonly kind: 'waiting' }
  /** `unsure`: an earlier press got no answer and may still have booked. */
  | { readonly kind: 'refused'; readonly reason: 'full' | 'started' | 'cancelled'; readonly unsure: boolean }
  /**
   * `failed`: nothing was booked. `busy`: the same, the server gave up waiting. `unknown`: no answer, and no booking
   * found yet. `unread`: no answer, and it couldn't be checked either.
   */
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly confirmed: boolean;
      /** `unknown` and `unread`: no answer at all, as against a server error. */
      readonly noAnswer: boolean;
    }
  /**
   * Refused: too many bookings in an hour, or of this class in a day (429, NFR-12). `retryAfter` in seconds. `unsure`:
   * an earlier press got no answer and may still have booked.
   */
  | {
      readonly kind: 'limited';
      readonly retryAfter: number | undefined;
      readonly confirmed: boolean;
      readonly unsure: boolean;
    }
  /**
   * Another account is signed in in this browser than the one the page was showing. `unsure`: whether an earlier press
   * booked a seat for that other account is unknown. `refused`: the press that met it was refused or not sent.
   */
  | { readonly kind: 'switched'; readonly unsure: boolean; readonly refused: boolean }
  /** Signed out in another tab before it was known whether the booking went through. */
  | { readonly kind: 'signed-out' }
  /** Nothing was sent: the time, title or price is no longer what the page showed when the button was pressed. */
  | { readonly kind: 'changed'; readonly unsure: boolean };

const IDLE: BookingPhase = { kind: 'idle' };
const PROGRESS_AFTER_MS = 500;

/** The signed-in customer's booking of the class on the page (SCR-02; US-18, US-19). */
@Service({ autoProvided: false })
export class ClassBookingStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /** Call from an injection context. */
  open(classId: Signal<string>, page: ClassOnPage, session: Session) {
    const userId = computed(() => session.user()?.id ?? null);
    const state = getMyClassStateResource(() =>
      // Read, so that another person's sign-in reads again and never shows the last person's booking.
      userId() && session.isCustomer() ? { path: { classId: classId() } } : undefined,
    );
    const phase = linkedSignal<{ id: string; user: string | null }, BookingPhase>({
      source: () => ({ id: classId(), user: userId() }),
      computation: (now, previous) => {
        const before = previous?.source;
        if (!previous || before?.id !== now.id || !before.user || before.user === now.user) return IDLE;
        const unsure = isUnsure(previous.value);
        if (now.user) return { kind: 'switched', unsure, refused: isRefusal(previous.value) };
        return unsure ? { kind: 'signed-out' } : IDLE;
      },
    });
    const booking = computed((): MyBooking | null => (state.hasValue() ? state.value().booking : null));

    /** A seat or a place that shows is the end of any doubt about it. */
    const noteShown = (mine: MyClassState, userId: string): void => {
      if (mine.booking) this.#lostAnswers.set(userId, bookChange(mine.classId), false);
      if (mine.waitlistEntry) this.#lostAnswers.set(userId, joinChange(mine.classId), false);
    };
    // Also the page's own reads, not only those made after a lost answer. Another tab may have signed somebody else in,
    // and then the read shows that person's booking: who is signed in is asked before a doubt is ended (ADR-009).
    effect(() => {
      const user = userId();
      if (!user || !state.hasValue()) return;
      const mine = state.value();
      const doubted =
        (mine.booking && this.#lostAnswers.has(user, bookChange(mine.classId))) ||
        (mine.waitlistEntry && this.#lostAnswers.has(user, joinChange(mine.classId)));
      if (!doubted) return;
      void session.refresh().then((answered) => {
        if (answered && session.user()?.id === user) noteShown(mine, user);
      });
    });

    /** Reads the class again for its seats and state. A failed read leaves the page as it is: null. */
    const refreshClass = async (id: string): Promise<ClassDetails | 'deleted' | null> => {
      try {
        const { data } = await unwrap(getClassDetails({ path: { classId: id } }));
        if (classId() === id) page.set(data);
        return data;
      } catch (error) {
        // Deleted meanwhile: the page's own read then says "Class not found".
        if (!(error instanceof ApiError) || error.status !== 404) return null;
        page.reload();
        return 'deleted';
      }
    };

    /**
     * The person's booking and waitlist place as the server has them now; `undefined` when they can't be read. Who is
     * signed in is asked again after the read, and what was read is dropped unless it is still `userId` (ADR-009).
     */
    const readState = async (id: string, userId: string): Promise<MyClassState | undefined> => {
      try {
        const { data } = await unwrap(getMyClassState({ path: { classId: id } }));
        if (!(await session.refresh()) || session.user()?.id !== userId) return undefined;
        noteShown(data, userId);
        if (classId() === id) state.set(data);
        return data;
      } catch {
        return undefined;
      }
    };
    const readBooking = async (id: string, userId: string): Promise<MyBooking | null | undefined> => {
      const mine = await readState(id, userId);
      return mine && mine.booking;
    };

    /**
     * One press of "Book a seat". Before anything is sent: who is signed in is read again (another tab may have changed
     * it), so is the class (FR-32 goes by the server's time now, not when the page was opened), and after a lost answer
     * so is the booking, so that nothing is sent twice blindly.
     */
    const send = async (): Promise<void> => {
      const last = phase();
      const user = session.user();
      if (last.kind === 'sending' || !user) return;
      const id = classId();
      const shown = page.value();
      const confirmed =
        last.kind === 'confirming' || ((last.kind === 'failed' || last.kind === 'limited') && last.confirmed);
      const change = bookChange(id);
      const lost = isUnsure(last) || this.#lostAnswers.has(user.id, change);
      /** What is now known of the change, also when nobody is here to be told. */
      const remember = (unanswered: boolean) => this.#lostAnswers.set(user.id, change, unanswered);
      let noAnswer = last.kind === 'failed' && last.noAnswer;
      const left = () => this.#destroyRef.destroyed || classId() !== id;
      // Asked after every wait: nothing of one person is sent, kept or shown once another is signed in. The phase is
      // then already `switched` (or idle after a sign-out), by the linkedSignal above.
      const gone = () => left() || session.user()?.id !== user.id;
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread') =>
        phase.set({ kind: 'failed', problem, confirmed, noAnswer });
      const switched = () => phase.set({ kind: 'switched', unsure: lost, refused: true });

      phase.set({ kind: 'sending', confirmed, unsettled: lost });

      const answered = await session.refresh();
      if (left()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      if (now?.id !== user.id) return switched();
      if (!answered) return failed(lost ? 'unread' : 'failed');

      if (lost) {
        const found = await readBooking(id, user.id);
        if (gone()) return;
        if (found === undefined) return failed('unread');
        if (found) {
          await refreshClass(id);
          if (!gone()) phase.set({ kind: 'found' });
          return;
        }
      }

      const current = await refreshClass(id);
      if (gone()) return;
      // The page is about to say "Class not found".
      if (current === 'deleted') return phase.set(IDLE);
      if (!current) return failed(lost ? 'unknown' : 'failed');
      const open = current.status === 'SCHEDULED' && !current.started && current.availability === 'AVAILABLE';
      // What is booked is what the person has seen (Q7).
      if (open && shown && !sameOffer(shown, current)) return phase.set({ kind: 'changed', unsure: lost });
      if (open && !current.cancellableOnlineIfBookedNow && !confirmed)
        return phase.set({ kind: 'confirming', unsure: lost });

      // From here on a switch of account leaves it open whether this person got the seat.
      /** This request booked nothing; an earlier one without an answer still may have. */
      const refused = (problem: 'failed' | 'busy') => failed(lost ? 'unknown' : problem);
      phase.set({ kind: 'sending', confirmed, unsettled: true });
      // Unanswered until answered: the page can be left meanwhile.
      remember(true);
      try {
        // The account the page was showing when the button was pressed, never whoever is signed in by now (ADR-009).
        const { data } = await unwrap(createMyBooking({ body: { classId: id }, headers: { 'X-Account-Id': user.id } }));
        remember(false);
        if (gone()) return;
        state.set({ classId: id, booking: data, waitlistEntry: null });
        phase.set({ kind: 'booked', email: user.email });
        await refreshClass(id);
      } catch (error) {
        // A refusal settles this request, never an earlier one.
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) remember(lost);
        // Not yet `gone()`: a 409 for another account is said also when the change of person is already known.
        if (!(error instanceof ApiError && error.isDifferentAccount) && gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (error.isDifferentAccount) {
          if (left()) return;
          // This press booked nothing: a change of person found now must not leave it in doubt.
          phase.set({ kind: 'sending', confirmed, unsettled: lost });
          const known = await session.refresh();
          if (left()) return;
          const signedIn = session.user();
          if (known && !signedIn) {
            if (lost) return phase.set({ kind: 'signed-out' });
            await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
            return;
          }
          if (signedIn?.id !== user.id || signedIn.role !== user.role) switched();
          else {
            refused('failed');
            // What the page showed is discarded and read again, and kept only if it is still this person's: the
            // question above may have got no answer while another account is signed in. For another person that happens
            // by itself.
            await readState(id, user.id);
          }
          await refreshClass(id);
          return;
        }
        if (error.isRateLimited) {
          return phase.set({ kind: 'limited', retryAfter: error.retryAfter, confirmed, unsure: lost });
        }
        if (isBusy(error)) return refused('busy');
        if (isOutcomeUnknown(error)) {
          noAnswer = error.status === 0;
          const found = await readBooking(id, user.id);
          if (gone()) return;
          if (found === undefined) return failed('unread');
          if (!found) return failed('unknown');
          phase.set({ kind: 'found' });
          await refreshClass(id);
          return;
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return phase.set(IDLE);
        const slug = error.problem?.type.split('/').pop();
        if (slug === 'already-booked') {
          await readBooking(id, user.id);
          if (gone()) return;
          phase.set({ kind: 'already' });
          await refreshClass(id); // another tab has taken a seat: the count on the page is old
          return;
        }
        if (slug === 'already-waiting') {
          await readState(id, user.id);
          if (gone()) return;
          phase.set({ kind: 'waiting' });
          // Only a full class whose waitlist is open answers so: the card must not call it closed, read or not.
          page.update((shown) => shown && { ...shown, seatsLeft: 0, availability: 'FULL', waitlistOpen: true });
          await refreshClass(id);
          return;
        }
        const reason = slug ? REFUSALS[slug] : undefined;
        if (reason) {
          phase.set({ kind: 'refused', reason, unsure: lost });
          // The refusal is the newest word on the class: nothing on the page contradicts it, also if the read fails.
          // Whether there is a waitlist to offer instead comes with the refusal (AC-19.2, 19.3).
          const waitlistOpen = reason === 'full' && !!error.problem?.waitlistOpen;
          page.update((shown) => shown && { ...shown, ...REFUSED_FACTS[reason], waitlistOpen });
          await refreshClass(id);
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
          // Refused, so nothing is unsettled for the person who pressed. When the read failed too, they are still shown
          // as signed in: nobody else can be named (R8).
          const changed = signedIn.id !== user.id || signedIn.role !== user.role;
          return changed ? switched() : refused('failed');
        }
        if (error.isCsrfRefusal) await session.refreshCsrfToken();
        if (!gone()) refused('failed');
      }
    };

    const book = async (): Promise<void> => {
      if (phase().kind === 'sending') return;
      // Only when it takes a moment: said at once, it came after the outcome of a quick booking (Q1).
      let announced = false;
      const progress = setTimeout(() => {
        if (this.#destroyRef.destroyed || phase().kind !== 'sending') return;
        announced = true;
        void this.#announcer.announce('Booking your seat…', 'polite');
      }, PROGRESS_AFTER_MS);
      try {
        await this.#actions.during(send);
      } finally {
        clearTimeout(progress);
        // Takes back what the announcer may still be about to say.
        if (announced) void this.#announcer.announce('', 'polite');
      }
    };

    return {
      state,
      phase: phase.asReadonly(),
      booking,
      book,
      /**
       * Reads the person's state anew, after the server refused the account the page was showing or after a read that
       * failed. Kept only if that person is still signed in.
       */
      reload: async (): Promise<void> => {
        const user = userId();
        if (!user) return;
        // A read that failed is asked again by the resource itself, which shows that it is being read. Who is signed in
        // is asked too: for another person the page then reads afresh.
        if (state.error()) {
          state.reload();
          await session.refresh();
        } else await readState(classId(), user);
      },
      /** The person's state, for what joining and leaving the waitlist change. */
      set: (value: MyClassState): void => state.set(value),
      readState,
      /** Reads the class again, for what has happened to its seats or state since. */
      refreshClass,
      /** What a booking attempt said no longer holds, e.g. the booking has been cancelled since. */
      reset: (): void => {
        if (phase().kind !== 'sending') phase.set(IDLE);
      },
      /** "Go back" from the FR-32 question: nothing has been sent. */
      goBack: (): void => {
        // Material leaves a `disabledInteractive` native button clickable: once the answer is being sent it is too late.
        const open = phase();
        if (open.kind !== 'confirming') return;
        // Going back doesn't settle an earlier press whose answer was lost.
        phase.set(open.unsure ? { kind: 'failed', problem: 'unknown', confirmed: false, noAnswer: true } : IDLE);
      },
    };
  }
}

const REFUSALS: Partial<Record<string, 'full' | 'started' | 'cancelled'>> = {
  'class-full': 'full',
  'class-started': 'started',
  'class-cancelled': 'cancelled',
};

const REFUSED_FACTS: Record<'full' | 'started' | 'cancelled', Partial<ClassDetails>> = {
  full: { seatsLeft: 0, availability: 'FULL' },
  started: { started: true },
  cancelled: { status: 'CANCELLED', availability: 'CANCELLED' },
};

/** Whether this is a press that was refused or not sent, as against none at all or one that booked. */
function isRefusal(phase: BookingPhase): boolean {
  if (phase.kind === 'switched') return phase.refused;
  return ['sending', 'refused', 'limited', 'failed', 'changed', 'confirming'].includes(phase.kind);
}

/** Whether this phase leaves it unknown that a seat was booked. */
function isUnsure(phase: BookingPhase): boolean {
  if (phase.kind === 'sending') return phase.unsettled;
  if (phase.kind === 'changed' || phase.kind === 'confirming' || phase.kind === 'refused') return phase.unsure;
  if (phase.kind === 'limited') return phase.unsure;
  return phase.kind === 'failed' && (phase.problem === 'unknown' || phase.problem === 'unread');
}
