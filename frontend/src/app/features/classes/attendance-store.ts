import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DestroyRef, Service, Signal, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { getRoster, markAttendance } from '../../api/sdk.gen';
import type { AttendanceValue, Roster } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import type { StaffSession } from './staff-session';

/** A mark of one booking that was not saved, as far as can be told. Shown with that person. */
export type MarkProblem =
  /** Refused: the window hasn't opened (AC-33.3). */
  | { readonly kind: 'not-open'; readonly from: string | null; readonly unsure: boolean }
  /** The booking is no longer there to be marked. */
  | { readonly kind: 'gone' }
  /** `unknown` and `unread`: it may have been saved. */
  | {
      readonly kind: 'failed';
      readonly problem: 'failed' | 'busy' | 'unknown' | 'unread';
      readonly noAnswer: boolean;
      /** What was pressed, and what was shown then: a read that shows `wanted` settles it. */
      readonly wanted: AttendanceValue;
      readonly before: AttendanceValue | null;
    };

export type MarkState = MarkProblem & {
  readonly bookingId: string;
  readonly name: string;
  /** Chosen while the mark this is about was on its way, and not sent after how that ended. */
  readonly notSent?: AttendanceValue;
};

/** What holds for the whole page: another account, or the end of the window (AC-33.5). */
export type PageProblem =
  | { readonly kind: 'ended'; readonly until: string | null; readonly pressed: readonly Press[] }
  | { readonly kind: 'switched'; readonly pressed: readonly Press[] };

/** A press the page-wide message is about. `unsure`: it, or an earlier one, may have been saved. */
export interface Press {
  readonly bookingId: string;
  readonly name: string;
  readonly unsure: boolean;
  readonly notSent?: AttendanceValue;
  /** Saved just before the choice that was not sent. */
  readonly saved?: AttendanceValue;
}

/** A mark that is saved. `checked`: no answer came back at first, and reading the roster showed it. */
export interface MarkSaved {
  readonly bookingId: string;
  readonly name: string;
  readonly value: AttendanceValue;
  readonly checked: boolean;
}

/** The page's roster, as far as marking needs it. */
export interface MarkedRoster {
  readonly current: Signal<Roster | null>;
  update(change: (roster: Roster | undefined) => Roster | undefined): void;
  reload(): void;
  /** Make a change that adds or removes text, without moving the controls the person is at. */
  hold(change: () => void): void;
}

const PROGRESS_AFTER_MS = 500;

const markChange = (bookingId: string, value: AttendanceValue): string => `mark ${bookingId} ${value}`;

interface Place {
  readonly id: string;
  readonly user: string | null;
  readonly staff: boolean;
}

/** Attendance marks of one class (SCR-13; US-33). Provided by the page. */
@Service({ autoProvided: false })
export class AttendanceStore {
  readonly #router = inject(Router);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #destroyRef = inject(DestroyRef);
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);

  /** Call from an injection context. */
  open(classId: Signal<string>, session: StaffSession, roster: MarkedRoster) {
    const place = computed<Place>(() => ({
      id: classId(),
      user: session.user()?.id ?? null,
      staff: session.isStaff(),
    }));
    /** The marks on their way, by booking: never more than one request for a booking. */
    const saving = signal<ReadonlyMap<string, AttendanceValue>>(new Map());
    /** The last other choice made while a booking's mark was on its way: sent when that one is saved. */
    const queued = signal<ReadonlyMap<string, AttendanceValue>>(new Map());
    const without = (map: ReadonlyMap<string, AttendanceValue>, id: string) =>
      new Map([...map].filter(([key]) => key !== id));
    /** The choice that now won't be sent, taken off the buttons, to be said. */
    const takeQueued = (bookingId: string): AttendanceValue | undefined => {
      const value = queued().get(bookingId);
      if (value) queued.update((map) => without(map, bookingId));
      return value;
    };
    /** One per booking: one person's failure says nothing about another's, and doesn't hide it. */
    const problems = linkedSignal<Place, ReadonlyMap<string, MarkState>>({
      source: place,
      computation: (now, previous) => {
        const before = previous?.source;
        return previous && before?.id === now.id && before.user === now.user && now.staff ? previous.value : new Map();
      },
    });
    const page = linkedSignal<Place, PageProblem | null>({
      source: place,
      computation: (now, previous) => {
        const before = previous?.source;
        const value = previous?.value ?? null;
        if (!before || before.id !== now.id || !now.staff) return null;
        return before.user === now.user || value?.kind === 'switched' ? value : null;
      },
    });
    const saved = linkedSignal<Place, MarkSaved | null>({ source: place, computation: () => null });

    const unsure = (userId: string, bookingId: string): boolean =>
      this.#lostAnswers.has(userId, markChange(bookingId, 'ATTENDED')) ||
      this.#lostAnswers.has(userId, markChange(bookingId, 'NO_SHOW'));
    const settle = (userId: string, bookingId: string): void => {
      this.#lostAnswers.set(userId, markChange(bookingId, 'ATTENDED'), false);
      this.#lostAnswers.set(userId, markChange(bookingId, 'NO_SHOW'), false);
    };
    const drop = (bookingId: string): void => {
      if (!problems().has(bookingId)) return;
      problems.update((map) => new Map([...map].filter(([id]) => id !== bookingId)));
    };

    // A later read that shows what was pressed settles it: nothing is left to say or to doubt.
    effect(() => {
      const bookings = roster.current()?.bookings ?? [];
      const settled = [...problems().values()].filter(
        (state) =>
          state.kind === 'failed' &&
          !state.notSent &&
          state.wanted !== state.before &&
          bookings.some((each) => each.bookingId === state.bookingId && each.attendance === state.wanted),
      );
      untracked(() => {
        for (const { bookingId } of settled) {
          settle(session.user()?.id ?? '', bookingId);
          roster.hold(() => drop(bookingId));
        }
      });
    });

    /** The bookings whose last request is known to have saved its mark. */
    const keptNow = new Set<string>();
    const send = async (
      bookingId: string,
      name: string,
      value: AttendanceValue,
      shown: AttendanceValue | null,
      savedBefore?: AttendanceValue,
    ) => {
      const user = session.user();
      if (!user) return;
      const id = classId();
      const lost = unsure(user.id, bookingId);
      const left = () => this.#destroyRef.destroyed || classId() !== id;
      const gone = () => left() || session.user()?.id !== user.id;
      const tell = (state: MarkProblem) => {
        const notSent = takeQueued(bookingId);
        if (!session.isStaff()) return;
        roster.hold(() =>
          problems.update((map) => new Map(map).set(bookingId, { ...state, bookingId, name, notSent })),
        );
      };
      const failed = (problem: 'failed' | 'busy' | 'unknown' | 'unread', noAnswer = false) =>
        tell({ kind: 'failed', problem, noAnswer, wanted: value, before: shown });
      const done = (checked: boolean) => {
        keptNow.add(bookingId);
        // With another choice to follow, this one is not what the buttons show: only the last is said.
        if (!queued().has(bookingId)) saved.set({ bookingId, name, value, checked });
      };
      /** Another member of staff is signed in: the list is read again for them, as the message points to it. */
      const tellSwitched = (inDoubt: boolean, before: Pick<Press, 'saved' | 'notSent'> = {}): void => {
        const notSent = takeQueued(bookingId) ?? before.notSent;
        if (left() || !session.isStaff()) return;
        roster.reload();
        roster.hold(() =>
          page.update((now) => {
            const earlier = now?.kind === 'switched' ? now.pressed : [];
            return {
              kind: 'switched',
              pressed: [...earlier, { ...before, bookingId, name, unsure: inDoubt, notSent }],
            };
          }),
        );
      };

      const answered = await session.refresh();
      if (left()) return;
      const now = session.user();
      if (answered && !now) {
        await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
        return;
      }
      // A second choice stops here, but the first one before it was saved.
      if (now?.id !== user.id) return tellSwitched(lost, savedBefore && { saved: savedBefore, notSent: value });
      if (!answered) return failed(lost ? 'unread' : 'failed');

      /** This request did nothing; an earlier one without an answer still may have. */
      const refused = (kind: 'failed' | 'busy') => failed(lost ? 'unknown' : kind);
      // Unanswered until answered: the page can be left meanwhile.
      this.#lostAnswers.set(user.id, markChange(bookingId, value), true);
      /** What was in doubt before this request is all that is left once it is refused. */
      const refusedNow = () => {
        if (!lost) settle(user.id, bookingId);
      };
      try {
        await unwrap(markAttendance({ path: { bookingId }, body: { value } }));
        settle(user.id, bookingId);
        if (gone()) return tellSwitched(true);
        roster.update((data) => data && withMark(data, bookingId, value));
        done(false);
      } catch (error) {
        if (error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error))) refusedNow();
        if (gone()) return tellSwitched(true);
        if (!(error instanceof ApiError)) throw error;
        if (isBusy(error)) return refused('busy');
        if (isOutcomeUnknown(error)) {
          const noAnswer = error.status === 0;
          let found: Roster;
          try {
            found = (await unwrap(getRoster({ path: { classId: id } }))).data;
          } catch {
            if (gone()) return tellSwitched(true);
            return failed('unread', noAnswer);
          }
          if (gone()) return tellSwitched(true);
          const booking = found.bookings.find((each) => each.bookingId === bookingId);
          if (!booking) {
            settle(user.id, bookingId);
            tell({ kind: 'gone' });
            return roster.reload();
          }
          // Only this booking is taken over: the rest of this snapshot may be older than another mark saved since.
          roster.update((data) => data && withMark(data, bookingId, booking.attendance));
          if (booking.attendance !== value) return failed('unknown', noAnswer);
          settle(user.id, bookingId);
          return done(true);
        }
        // The session ended: the signed-out page takes over (error interceptor).
        if (error.status === 401) return;
        const slug = error.problem?.type.split('/').pop();
        if (slug === 'attendance-window-not-open') {
          tell({ kind: 'not-open', from: error.problem?.markableFrom ?? null, unsure: lost });
        } else if (slug === 'attendance-window-closed') {
          const until = error.problem?.markableUntil ?? null;
          const notSent = takeQueued(bookingId);
          roster.hold(() =>
            page.update((state) => {
              const earlier = state?.kind === 'ended' ? state.pressed : [];
              return { kind: 'ended', until, pressed: [...earlier, { bookingId, name, unsure: lost, notSent }] };
            }),
          );
        } else if (slug === 'booking-not-confirmed' || error.status === 404) {
          settle(user.id, bookingId);
          tell({ kind: 'gone' });
        } else if (error.status === 403 && !error.isCsrfRefusal) {
          return;
        } else {
          if (error.isCsrfRefusal) await session.refreshCsrfToken();
          if (!gone()) refused('failed');
          return;
        }
        roster.reload();
      }
    };

    /** True where the mark is saved: only then is a choice made meanwhile sent too. */
    const attempt = async (...mark: Parameters<typeof send>) => {
      const [bookingId] = mark;
      keptNow.delete(bookingId);
      await send(...mark);
      return keptNow.delete(bookingId);
    };

    return {
      saving: saving.asReadonly(),
      queued: queued.asReadonly(),
      problems: problems.asReadonly(),
      page: page.asReadonly(),
      saved: saved.asReadonly(),
      /** Nothing of it may be seen any more: it names customers. */
      clear: (): void => {
        problems.set(new Map());
        page.set(null);
        saved.set(null);
      },
      /** Another action has something to say: what was said for the whole page goes. What is said of a person stays. */
      clearPage: (): void => {
        page.set(null);
        saved.set(null);
      },
      mark: async (bookingId: string, name: string, value: AttendanceValue, shown: AttendanceValue | null) => {
        const underWay = saving().get(bookingId);
        if (underWay) {
          // Remembered, the last one only: what is on its way already needs no second sending.
          queued.update((map) => (value === underWay ? without(map, bookingId) : new Map(map).set(bookingId, value)));
          return;
        }
        // Set at once: the control shows what was pressed. The mark shown already is sent again too: it may be stale.
        saving.update((map) => new Map(map).set(bookingId, value));
        roster.hold(() => {
          saved.set(null);
          drop(bookingId);
          page.set(null);
        });
        let announced = false;
        const progress = setTimeout(() => {
          if (this.#destroyRef.destroyed || !saving().has(bookingId)) return;
          announced = true;
          void this.#announcer.announce('Saving the mark…', 'polite');
        }, PROGRESS_AFTER_MS);
        try {
          await this.#actions.during(async () => {
            let [sent, before] = [value, shown];
            let savedBefore: AttendanceValue | undefined;
            while (await attempt(bookingId, name, sent, before, savedBefore)) {
              const next = takeQueued(bookingId);
              if (!next) return;
              saving.update((map) => new Map(map).set(bookingId, next));
              savedBefore = sent;
              [sent, before] = [next, sent];
            }
          });
        } finally {
          clearTimeout(progress);
          if (announced) void this.#announcer.announce('', 'polite');
          takeQueued(bookingId);
          saving.update((map) => without(map, bookingId));
        }
      },
    };
  }
}

function withMark(data: Roster, bookingId: string, value: AttendanceValue | null): Roster {
  return {
    ...data,
    bookings: data.bookings.map((booking) =>
      booking.bookingId === bookingId ? { ...booking, attendance: value } : booking,
    ),
  };
}
