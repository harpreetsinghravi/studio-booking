import { Service, computed, signal } from '@angular/core';
import { listScheduleResource } from '../../api/@angular/common.gen';
import { listSchedule } from '../../api/sdk.gen';
import type { ClassSummary } from '../../api/types.gen';
import { toProblem, unwrap } from '../../core/http/api-error';

export const SCHEDULE_PAGE_SIZE = 20;

/** The public schedule (SCR-01): the first page as a resource, further pages appended on request. */
@Service({ autoProvided: false })
export class ScheduleStore {
  readonly #first = listScheduleResource(() => ({ query: { page: 0, size: SCHEDULE_PAGE_SIZE } }));
  readonly #more = signal<readonly ClassSummary[]>([]);
  readonly #nextPage = signal(1);
  readonly #totalPages = signal<number | null>(null);

  readonly #loadingMore = signal(false);
  readonly loadingMore = this.#loadingMore.asReadonly();
  readonly #moreFailed = signal(false);
  readonly moreFailed = this.#moreFailed.asReadonly();

  readonly loaded = computed(() => this.#first.hasValue());
  readonly failed = computed(() => !this.#first.hasValue() && this.#first.error() !== undefined);
  readonly errorReference = computed(() => toProblem(this.#first.error())?.correlationId);
  readonly classes = computed<readonly ClassSummary[]>(() => {
    if (!this.#first.hasValue()) return [];
    const first = this.#first.value().content;
    // A class that leaves the list between two requests shifts the pages: never show one twice.
    const seen = new Set(first.map((item) => item.id));
    return [...first, ...this.#more().filter((item) => !seen.has(item.id))];
  });
  readonly hasMore = computed(
    () => this.#first.hasValue() && this.#nextPage() < (this.#totalPages() ?? this.#first.value().page.totalPages),
  );

  retry(): void {
    this.#first.reload();
  }

  /** Appends the next page and answers how many classes were added. A second call while one runs does nothing. */
  async loadMore(): Promise<number> {
    if (this.#loadingMore() || !this.hasMore()) return 0;
    this.#loadingMore.set(true);
    this.#moreFailed.set(false);
    try {
      const { data } = await unwrap(listSchedule({ query: { page: this.#nextPage(), size: SCHEDULE_PAGE_SIZE } }));
      const before = this.classes().length;
      const known = new Set(this.classes().map((item) => item.id));
      this.#more.update((more) => [...more, ...data.content.filter((item) => !known.has(item.id))]);
      this.#nextPage.update((page) => page + 1);
      this.#totalPages.set(data.page.totalPages);
      return this.classes().length - before;
    } catch {
      this.#moreFailed.set(true);
      return 0;
    } finally {
      this.#loadingMore.set(false);
    }
  }
}
