import { Service, Signal, computed, linkedSignal, resource } from '@angular/core';
import type { RosterWaitlistEntry } from '../../api/types.gen';
import { getClassWaitlist } from '../../api/sdk.gen';
import { unwrap } from '../../core/http/api-error';
import type { StaffSession } from './staff-session';

/** The largest page the API gives. */
const PAGE_SIZE = 100;

/** The waitlist of one class (SCR-13; US-32). Provided by the page. */
@Service({ autoProvided: false })
export class WaitlistStore {
  /** Every waiting entry, in position order: SCR-13 shows them all, without a pager. */
  async readAll(classId: string): Promise<readonly RosterWaitlistEntry[]> {
    const entries: RosterWaitlistEntry[] = [];
    for (let page = 0, pages = 1; page < pages; page++) {
      const { data } = await unwrap(getClassWaitlist({ path: { classId }, query: { page, size: PAGE_SIZE } }));
      entries.push(...data.content);
      pages = data.page.totalPages;
    }
    return entries;
  }

  /**
   * `seen` is what the roster says of the class's numbers: when it changes, the waitlist is read again. `undefined`
   * while there is no roster, and then nothing is asked for. Call from an injection context.
   */
  open(classId: Signal<string>, session: StaffSession, seen: Signal<string | undefined>) {
    const who = computed(() => `${classId()} ${session.user()?.id ?? ''}`);
    const list = resource({
      params: () => {
        const numbers = seen();
        return session.isStaff() && numbers !== undefined ? { id: classId(), who: who(), numbers } : undefined;
      },
      loader: ({ params }) => this.readAll(params.id),
    });
    // What was read last stays while it is read again, for the same class and the same person only.
    const entries = linkedSignal<
      { who: string; value: readonly RosterWaitlistEntry[] | undefined },
      readonly RosterWaitlistEntry[] | undefined
    >({
      source: () => ({ who: who(), value: list.hasValue() ? list.value() : undefined }),
      computation: (now, previous) => now.value ?? (previous?.source.who === now.who ? previous.value : undefined),
    });
    return {
      entries: entries.asReadonly(),
      error: list.error,
      isLoading: list.isLoading,
      reload: (): void => void list.reload(),
    };
  }
}
