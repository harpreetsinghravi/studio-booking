import { Service, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { listScheduleResource } from '../../api/@angular/common.gen';
import { listSchedule } from '../../api/sdk.gen';
import type { ClassSummary } from '../../api/types.gen';
import { toProblem, unwrap } from '../../core/http/api-error';
import { ScheduleMemory } from './schedule-memory';

export const SCHEDULE_PAGE_SIZE = 20;

/** The public schedule (SCR-01): the first page as a resource, further pages appended on request. */
@Service({ autoProvided: false })
export class ScheduleStore {
  readonly #memory = inject(ScheduleMemory);
  /** After Back or Forward only; a link to the schedule starts it afresh. */
  readonly restored = inject(Router).currentNavigation()?.trigger === 'popstate' ? this.#memory.snapshot : null;
  readonly #first = listScheduleResource(() => ({ query: { page: 0, size: SCHEDULE_PAGE_SIZE } }));
  // A restored list is shown at once; page 0, read again, then brings its seats up to date.
  readonly #list = linkedSignal<readonly ClassSummary[]>(() => {
    const fresh = this.#first.hasValue() ? this.#first.value().content : [];
    return this.restored ? inStartOrder(this.restored.classes, fresh) : fresh;
  });
  readonly #nextPage = linkedSignal<number>(() => this.restored?.nextPage ?? (this.#first.hasValue() ? 1 : 0));
  readonly #totalPages = linkedSignal<number>(() =>
    this.#first.hasValue() ? this.#first.value().page.totalPages : (this.restored?.totalPages ?? 0),
  );

  readonly #loadingMore = signal(false);
  readonly loadingMore = this.#loadingMore.asReadonly();
  /** The class to put focus back on, or null when this is not a way back. */
  readonly returnTo = this.restored ? this.#memory.openedId : null;
  readonly #moreFailed = signal(false);
  readonly moreFailed = this.#moreFailed.asReadonly();

  readonly loaded = computed(() => this.restored !== null || this.#first.hasValue());
  readonly failed = computed(() => !this.loaded() && this.#first.error() !== undefined);
  readonly errorReference = computed(() => toProblem(this.#first.error())?.correlationId);
  readonly classes = this.#list.asReadonly();
  readonly hasMore = computed(() => this.loaded() && this.#nextPage() < this.#totalPages());

  constructor() {
    if (!this.restored) this.#memory.openedId = null;
    // Kept as it changes, not on the way out: by then the resource has been destroyed and holds nothing.
    effect(() => {
      if (!this.loaded()) return;
      this.#memory.snapshot = { classes: this.#list(), nextPage: this.#nextPage(), totalPages: this.#totalPages() };
    });
  }

  opened(id: string): void {
    this.#memory.openedId = id;
  }

  retry(): void {
    this.#first.reload();
  }

  /**
   * Appends the next page and answers the ids of the classes it added, in order. A class that starts between two
   * requests moves every later one up a place, so the page before is read again with it; if even that holds nothing
   * known, everything is read from the start. A second call while one runs does nothing.
   */
  async loadMore(): Promise<readonly string[]> {
    if (this.#loadingMore() || !this.hasMore()) return [];
    this.#loadingMore.set(true);
    this.#moreFailed.set(false);
    try {
      const next = this.#nextPage();
      const known = new Set(this.#list().map((item) => item.id));
      // The new page first: what leaves the list before the second read is then still covered by it.
      const following = await this.#page(next);
      const previous = await this.#page(next - 1);
      let kept = this.#list();
      let read = [...previous.content, ...following.content];
      if (known.size > 0 && !previous.content.some((item) => known.has(item.id))) {
        kept = [];
        read = [];
        for (let page = 0; page <= next; page++) read.push(...(await this.#page(page)).content);
      }
      const merged = inStartOrder(kept, read);
      this.#list.set(merged);
      this.#nextPage.set(next + 1);
      this.#totalPages.set(following.page.totalPages);
      return merged.filter((item) => !known.has(item.id)).map((item) => item.id);
    } catch {
      this.#moreFailed.set(true);
      return [];
    } finally {
      this.#loadingMore.set(false);
    }
  }

  async #page(page: number) {
    return (await unwrap(listSchedule({ query: { page, size: SCHEDULE_PAGE_SIZE } }))).data;
  }
}

/** Each class once, as last read, by start and then id: the server's order. */
function inStartOrder(kept: readonly ClassSummary[], read: readonly ClassSummary[]): ClassSummary[] {
  const byId = new Map([...kept, ...read].map((item) => [item.id, item]));
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
