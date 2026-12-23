import { Service, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { listScheduleResource } from '../../api/@angular/common.gen';
import { listSchedule } from '../../api/sdk.gen';
import type { ClassSummary } from '../../api/types.gen';
import { toProblem, unwrap } from '../../core/http/api-error';
import { ScheduleMemory, ScheduleSnapshot } from './schedule-memory';

export const SCHEDULE_PAGE_SIZE = 20;

/** The public schedule (SCR-01): the first page as a resource, further pages appended on request. */
@Service({ autoProvided: false })
export class ScheduleStore {
  readonly #memory = inject(ScheduleMemory);
  /**
   * What was shown when the schedule was left, less the classes that have started since (RULE-15). After Back or
   * Forward only; a link to the schedule starts it afresh.
   */
  readonly restored =
    inject(Router).currentNavigation()?.trigger === 'popstate' ? notStarted(this.#memory.snapshot) : null;
  // A restored list is read again by `refresh`, every page of it.
  readonly #first = listScheduleResource(() =>
    this.restored ? undefined : { query: { page: 0, size: SCHEDULE_PAGE_SIZE } },
  );
  readonly #list = linkedSignal<readonly ClassSummary[]>(
    () => this.restored?.classes ?? (this.#first.hasValue() ? this.#first.value().content : []),
  );
  readonly #nextPage = linkedSignal<number>(() => this.restored?.nextPage ?? (this.#first.hasValue() ? 1 : 0));
  readonly #totalPages = linkedSignal<number>(
    () => this.restored?.totalPages ?? (this.#first.hasValue() ? this.#first.value().page.totalPages : 0),
  );
  #refreshing: Promise<void> | null = null;
  readonly #checking = signal(false);
  readonly checking = this.#checking.asReadonly();
  readonly #outdated = signal(false);
  /** The restored list could not be read again, so it may no longer be true. */
  readonly outdated = this.#outdated.asReadonly();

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
    if (!this.restored) this.forgetOpened();
    // Kept as it changes, not on the way out: by then the resource has been destroyed and holds nothing.
    effect(() => {
      if (!this.loaded()) return;
      this.#memory.snapshot = { classes: this.#list(), nextPage: this.#nextPage(), totalPages: this.#totalPages() };
    });
  }

  opened(id: string, top: number | null = null): void {
    this.#memory.openedId = id;
    this.#memory.openedTop = top;
  }

  /** Where the opened class's link was in the window, when this is a way back. */
  get returnTop(): number | null {
    return this.restored ? this.#memory.openedTop : null;
  }

  private forgetOpened(): void {
    this.#memory.openedId = null;
    this.#memory.openedTop = null;
  }

  /**
   * Reads every page a restored list covered and replaces the list with what they hold. `beforeChange` is called just
   * before what is shown changes. A call while one runs joins it.
   */
  refresh(beforeChange: () => void = () => undefined): Promise<void> {
    return (this.#refreshing ??= this.#reread(beforeChange).finally(() => (this.#refreshing = null)));
  }

  async #reread(beforeChange: () => void): Promise<void> {
    this.#checking.set(true);
    try {
      const covered = this.#nextPage();
      const read: ClassSummary[] = [];
      let totalPages = 0;
      // Last page first, as in `loadMore`: a class that starts meanwhile is then still covered. Page 0 comes last.
      for (let page = covered - 1; page >= 0; page--) {
        const answer = await this.#page(page);
        read.push(...answer.content);
        totalPages = answer.page.totalPages;
      }
      let pages = Math.max(1, Math.min(covered, totalPages));
      // A class added above can push the one to return to onto the next page.
      const opened = this.#memory.openedId;
      const has = (list: readonly ClassSummary[]) => list.some((item) => item.id === opened);
      if (opened && has(this.#list()) && !has(read) && covered < totalPages) {
        read.push(...(await this.#page(covered)).content);
        pages++;
      }
      beforeChange();
      this.#list.set(inStartOrder([], read));
      this.#nextPage.set(pages);
      this.#totalPages.set(totalPages);
      this.#outdated.set(false);
    } catch {
      beforeChange();
      this.#outdated.set(true);
    } finally {
      this.#checking.set(false);
    }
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
      // More is added only to a list that has been read again since it was restored.
      if (this.#refreshing || this.#outdated()) await this.refresh();
      if (this.#outdated()) {
        this.#moreFailed.set(true);
        return [];
      }
      if (!this.hasMore()) return [];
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

/** The snapshot without the classes that have started since; null when that leaves none to show. */
function notStarted(snapshot: ScheduleSnapshot | null): ScheduleSnapshot | null {
  if (!snapshot) return null;
  const now = Date.now();
  const classes = snapshot.classes.filter((item) => Date.parse(item.startAt) > now);
  return classes.length > 0 ? { ...snapshot, classes } : null;
}

/** Each class once, as last read, by start and then id: the server's order. */
function inStartOrder(kept: readonly ClassSummary[], read: readonly ClassSummary[]): ClassSummary[] {
  const byId = new Map([...kept, ...read].map((item) => [item.id, item]));
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
