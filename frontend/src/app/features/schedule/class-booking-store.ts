import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, inject, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { getMyClassStateResource } from '../../api/@angular/common.gen';
import { createMyBooking, getClassDetails, getMyClassState } from '../../api/sdk.gen';
import type { ClassDetails, CurrentUser, MyBooking } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';

/**
 * Where a booking made from the class page stands. `confirmed` marks that the person has already answered the
 * "can't be cancelled online" question (FR-32), so that a retry doesn't ask it again.
 */
export type BookingPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'confirming' }
  | { readonly kind: 'sending'; readonly confirmed: boolean }
  /** `email` is where the confirmation goes. */
  | { readonly kind: 'booked'; readonly email: string }
  /** The answer was lost, and reading back found the booking. */
  | { readonly kind: 'found' }
  | { readonly kind: 'already' }
  | { readonly kind: 'refused'; readonly reason: 'full' | 'started' | 'cancelled' }
  /**
   * `failed`: nothing was booked. `busy`: the same, the server gave up waiting. `unknown`: no answer, and no booking
   * found yet. `unread`: no answer, and it couldn't be checked either.
   */
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly confirmed: boolean;
    }
  /** Another account is signed in in this browser than the one the page was showing. */
  | { readonly kind: 'switched' };

const IDLE: BookingPhase = { kind: 'idle' };

/** The part of the page's class resource that booking brings up to date. */
export interface ClassOnPage {
  set(value: ClassDetails): void;
  reload(): boolean;
}

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface Session {
  readonly user: Signal<CurrentUser | null>;
  readonly isCustomer: Signal<boolean>;
  refresh(): Promise<boolean>;
  refreshCsrfToken(): Promise<void>;
}

/** The signed-in customer's booking of the class on the page (SCR-02; US-18, US-19). */
@Service({ autoProvided: false })
export class ClassBookingStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);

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
        return before?.id === now.id && before.user && now.user && before.user !== now.user
          ? { kind: 'switched' }
          : IDLE;
      },
    });
    const booking = computed((): MyBooking | null => (state.hasValue() ? state.value().booking : null));

    /** Reads the class again for its seats and state. A failed read leaves the page as it is. */
    const refreshClass = async (id: string): Promise<ClassDetails | null> => {
      try {
        const { data } = await unwrap(getClassDetails({ path: { classId: id } }));
        if (classId() === id) page.set(data);
        return data;
      } catch (error) {
        // Deleted meanwhile: the page's own read then says "Class not found".
        if (error instanceof ApiError && error.status === 404) page.reload();
        return null;
      }
    };

    /** The booking as the server has it now; `undefined` when it can't be read. */
    const readBooking = async (id: string): Promise<MyBooking | null | undefined> => {
      try {
        const { data } = await unwrap(getMyClassState({ path: { classId: id } }));
        if (classId() === id) state.set(data);
        return data.booking;
      } catch {
        return undefined;
      }
    };

    /**
     * One press of "Book a seat". Before anything is sent: who is signed in is read again (another tab may have changed
     * it), so is the class (FR-32 goes by the server's time now, not when the page was opened), and after a lost answer
     * so is the booking, so that nothing is sent twice blindly.
     */
    const book = async (): Promise<void> => {
      const last = phase();
      const user = session.user();
      if (last.kind === 'sending' || !user) return;
      const id = classId();
      const confirmed = last.kind === 'confirming' || (last.kind === 'failed' && last.confirmed);
      const lost = last.kind === 'failed' && (last.problem === 'unknown' || last.problem === 'unread');
      const gone = () => this.#destroyRef.destroyed || classId() !== id;
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread') =>
        phase.set({ kind: 'failed', problem, confirmed });

      phase.set({ kind: 'sending', confirmed });
      void this.#announcer.announce('Booking your seat…', 'polite');

      const answered = await session.refresh();
      if (gone()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      if (now?.id !== user.id) return phase.set({ kind: 'switched' });
      if (!answered) return failed(lost ? 'unread' : 'failed');

      if (lost) {
        const found = await readBooking(id);
        if (gone()) return;
        if (found === undefined) return failed('unread');
        if (found) {
          await refreshClass(id);
          return phase.set({ kind: 'found' });
        }
      }

      const current = await refreshClass(id);
      if (gone()) return;
      if (!current) return failed(lost ? 'unknown' : 'failed');
      const open = current.status === 'SCHEDULED' && !current.started && current.availability === 'AVAILABLE';
      if (open && !current.cancellableOnlineIfBookedNow && !confirmed) return phase.set({ kind: 'confirming' });

      try {
        const { data } = await unwrap(createMyBooking({ body: { classId: id } }));
        if (gone()) return;
        state.set({ classId: id, booking: data, waitlistEntry: null });
        phase.set({ kind: 'booked', email: user.email });
        await refreshClass(id);
      } catch (error) {
        if (gone()) return;
        if (!(error instanceof ApiError)) throw error;
        if (isBusy(error)) return failed('busy');
        if (isOutcomeUnknown(error)) {
          const found = await readBooking(id);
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
          await readBooking(id);
          if (!gone()) phase.set({ kind: 'already' });
          return;
        }
        const reason = slug ? REFUSALS[slug] : undefined;
        if (reason) {
          phase.set({ kind: 'refused', reason });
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
          if (!gone()) phase.set({ kind: 'switched' });
          return;
        }
        if (error.isCsrfRefusal) await session.refreshCsrfToken();
        failed('failed');
      }
    };

    return {
      state,
      phase: phase.asReadonly(),
      booking,
      book,
      /** "Go back" from the FR-32 question: nothing has been sent. */
      goBack: (): void => phase.set(IDLE),
    };
  }
}

const REFUSALS: Partial<Record<string, 'full' | 'started' | 'cancelled'>> = {
  'class-full': 'full',
  'class-started': 'started',
  'class-cancelled': 'cancelled',
};
