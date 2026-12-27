import { Service, Signal, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { getMyClassState, listMyBookingItems } from '../../api/sdk.gen';
import type {
  CurrentUser,
  MyBooking,
  MyBookingItem,
  MyClassState,
  MyItemScope,
  MyWaitlistEntry,
} from '../../api/types.gen';
import { toProblem, unwrap } from '../../core/http/api-error';
import { LostAnswers, bookChange, joinChange } from '../../core/http/lost-answers';

export const MY_PAGE_SIZE = 20;

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface ListSession {
  readonly user: Signal<CurrentUser | null>;
  readonly isCustomer: Signal<boolean>;
  refresh(): Promise<boolean>;
}

interface Lists {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly upcoming: ScopeList;
  readonly past: ScopeList;
  readonly reference?: string;
}

interface ScopeList {
  readonly items: readonly MyBookingItem[];
  /** How many pages `items` covers. */
  readonly pages: number;
  readonly totalPages: number;
}

const NONE: ScopeList = { items: [], pages: 1, totalPages: 0 };
const LOADING: Lists = { status: 'loading', upcoming: NONE, past: NONE };

/** The signed-in customer's bookings and waitlist places, upcoming and past (SCR-08; US-20). Provided by the page. */
@Service({ autoProvided: false })
export class MyBookingsStore {
  readonly #lostAnswers = inject(LostAnswers);

  /** Call from an injection context. */
  open(session: ListSession) {
    const userId = computed(() => (session.isCustomer() ? (session.user()?.id ?? null) : null));
    // Another person's sign-in empties the lists at once: nothing of the last one stays on screen.
    const lists = linkedSignal<string | null, Lists>({ source: userId, computation: () => LOADING });
    const busy = linkedSignal<string | null, { scope: MyItemScope | null; failed: MyItemScope | null }>({
      source: userId,
      computation: () => ({ scope: null, failed: null }),
    });
    /** Counts the reads, so that an answer overtaken by a later one is dropped. */
    let reads = 0;

    /** A seat or a place on either list is the end of any doubt about it. */
    const noteShown = (user: string, items: readonly MyBookingItem[]): void => {
      for (const { classInfo, booking, waitlistEntry } of items) {
        if (booking?.status === 'CONFIRMED') this.#lostAnswers.set(user, bookChange(classInfo.id), false);
        if (waitlistEntry?.status === 'WAITING') this.#lostAnswers.set(user, joinChange(classInfo.id), false);
      }
    };

    const page = async (scope: MyItemScope, number: number) =>
      (await unwrap(listMyBookingItems({ query: { scope, page: number, size: MY_PAGE_SIZE } }))).data;

    const scopeList = async (scope: MyItemScope, pages: number): Promise<ScopeList> => {
      const items: MyBookingItem[] = [];
      let totalPages = 0;
      for (let number = 0; number < pages; number++) {
        const answer = await page(scope, number);
        items.push(...answer.content);
        totalPages = answer.page.totalPages;
        if (number + 1 >= totalPages) break;
      }
      return { items: unique(items), pages, totalPages };
    };

    /**
     * Whether what was read may be shown to `user`: the server is asked who is signed in after the read, as another tab
     * may have changed it without this one knowing.
     */
    const stillTheirs = async (user: string): Promise<boolean> => {
      if (userId() !== user) return false;
      const answered = await session.refresh();
      return answered && userId() === user;
    };

    const load = async (): Promise<void> => {
      const user = userId();
      if (!user) return;
      const read = ++reads;
      const before = lists();
      // Upcoming items are read first: one that is cancelled between the two reads then shows in both, not in neither.
      try {
        const upcoming = await scopeList('UPCOMING', before.upcoming.pages);
        const past = await scopeList('PAST', before.past.pages);
        const theirs = await stillTheirs(user);
        if (read !== reads) return;
        if (theirs) {
          noteShown(user, [...upcoming.items, ...past.items]);
          lists.set({ status: 'ready', upcoming, past });
        } else if (userId() === user) lists.set({ ...LOADING, status: 'failed' });
      } catch (error) {
        if (read !== reads || userId() !== user) return;
        // A list that is on screen stays when reading it again fails.
        if (before.status !== 'ready') {
          lists.set({ ...LOADING, status: 'failed', reference: toProblem(error)?.correlationId });
        }
      }
    };

    /** The read of the lists for whoever is signed in now. */
    let first: Promise<void> = Promise.resolve();
    effect(() => {
      if (userId()) untracked(() => (first = load()));
    });

    return {
      status: computed(() => lists().status),
      reference: computed(() => lists().reference),
      upcoming: computed(() => lists().upcoming.items),
      past: computed(() => lists().past.items),
      hasMore: (scope: MyItemScope): boolean => {
        const list = scope === 'UPCOMING' ? lists().upcoming : lists().past;
        return list.pages < list.totalPages;
      },
      loadingMore: computed(() => busy().scope),
      moreFailed: computed(() => busy().failed),
      retry: (): Promise<void> => {
        lists.set(LOADING);
        return load();
      },
      reload: load,
      /** Resolves once the lists of the person signed in have been read, or couldn't be. */
      settled: (): Promise<void> => first,

      /** What the person has on one class now; `undefined` when it can't be read. */
      classState: async (classId: string): Promise<MyClassState | undefined> => {
        const user = userId();
        try {
          const { data } = await unwrap(getMyClassState({ path: { classId } }));
          // What was read is trusted only if the same person is still signed in after it (ADR-009).
          if (!user || !(await stillTheirs(user))) return undefined;
          if (data.booking) this.#lostAnswers.set(user, bookChange(classId), false);
          if (data.waitlistEntry) this.#lostAnswers.set(user, joinChange(classId), false);
          return data;
        } catch {
          return undefined;
        }
      },

      /** Appends the next page and answers the ids it added. */
      showMore: async (scope: MyItemScope): Promise<readonly string[]> => {
        const user = userId();
        const key = scope === 'UPCOMING' ? 'upcoming' : 'past';
        const list = lists()[key];
        if (!user || busy().scope || list.pages >= list.totalPages) return [];
        busy.set({ scope, failed: null });
        const read = ++reads;
        try {
          // The page before is read again with it: an item that moved up meanwhile is not lost between the two.
          const next = await page(scope, list.pages);
          const previous = await page(scope, list.pages - 1);
          const theirs = await stillTheirs(user);
          if (userId() !== user) return [];
          busy.set({ scope: null, failed: theirs ? null : scope });
          if (!theirs || read !== reads) return [];
          noteShown(user, [...previous.content, ...next.content]);
          const known = new Set(list.items.map((item) => item.id));
          const items = unique([...list.items, ...previous.content, ...next.content]);
          lists.update((value) => ({
            ...value,
            [key]: { items, pages: list.pages + 1, totalPages: next.page.totalPages },
          }));
          return items.filter((item) => !known.has(item.id)).map((item) => item.id);
        } catch {
          if (userId() === user) busy.set({ scope: null, failed: scope });
          return [];
        }
      },

      /** Shows at once what is now known of a booking: a cancelled one moves to the past list. */
      settle: (booking: MyBooking): void => {
        // What was being read may be older than this.
        reads++;
        lists.update((value) => {
          const item: MyBookingItem = {
            kind: 'BOOKING',
            id: booking.id,
            classInfo: booking.classInfo,
            sortAt: booking.classInfo.startAt,
            booking,
          };
          const others = (list: ScopeList) => list.items.filter((other) => other.id !== booking.id);
          if (booking.status === 'CONFIRMED') {
            const items = value.upcoming.items.map((other) => (other.id === booking.id ? item : other));
            return { ...value, upcoming: { ...value.upcoming, items } };
          }
          const past = [...others(value.past), item].sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt));
          return {
            ...value,
            upcoming: { ...value.upcoming, items: others(value.upcoming) },
            past: { ...value.past, items: past },
          };
        });
      },

      /** Shows at once what is now known of a waitlist place: one that has ended moves to the past list. */
      settleEntry: (entry: MyWaitlistEntry): void => {
        reads++;
        lists.update((value) => {
          const item: MyBookingItem = {
            kind: 'WAITLIST_ENTRY',
            id: entry.id,
            classInfo: entry.classInfo,
            sortAt: entry.classInfo.startAt,
            waitlistEntry: entry,
          };
          if (entry.status === 'WAITING') {
            const items = value.upcoming.items.map((other) => (other.id === entry.id ? item : other));
            return { ...value, upcoming: { ...value.upcoming, items } };
          }
          const others = (list: ScopeList) => list.items.filter((other) => other.id !== entry.id);
          const past = [...others(value.past), item].sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt));
          return {
            ...value,
            upcoming: { ...value.upcoming, items: others(value.upcoming) },
            past: { ...value.past, items: past },
          };
        });
      },

      /** Takes away a booking or a place that isn't there any more. */
      remove: (id: string): void => {
        reads++;
        lists.update((value) => ({
          ...value,
          upcoming: { ...value.upcoming, items: value.upcoming.items.filter((item) => item.id !== id) },
        }));
      },
    };
  }
}

function unique(items: readonly MyBookingItem[]): MyBookingItem[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}
