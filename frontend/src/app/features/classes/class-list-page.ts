import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  ViewContainerRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { ClassPeriod, StaffClassListItem } from '../../api/types.gen';
import { toProblem } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip, StatusTone } from '../../shared/ui/status-chip/status-chip';
import { formatDuration } from '../../shared/util/class-format';
import { formatStudioDay, keepTogether, studioParts } from '../../shared/util/studio-date';
import { ClassListStore, PAGE_SIZE } from './class-list-store';
import { DeleteClassData, DeleteClassDialog } from './delete-class-dialog';

interface ClassRow {
  readonly id: string;
  readonly title: string;
  readonly length: string;
  readonly teacher: string;
  /** "Tomorrow, 6:30 PM EST", or the full date and time. */
  readonly starts: string;
  /** The date under "Today" and "Tomorrow". */
  readonly date: string | null;
  readonly booked: string;
  readonly waiting: string;
  readonly status: { readonly label: string; readonly tone: StatusTone; readonly icon?: string };
  readonly canEdit: boolean;
  /** Nobody is booked or waiting. Whether anyone ever was is asked before deleting (FR-66). */
  readonly canDelete: boolean;
}

/** SCR-11, the staff landing page (US-11, US-13, US-14). No customer data here (FR-90). */
@Component({
  selector: 'app-class-list-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatPaginatorModule,
    MatTableModule,
    EmptyState,
    ErrorState,
    PageHeader,
    SlowNotice,
    StatusChip,
  ],
  providers: [ClassListStore],
  templateUrl: './class-list-page.html',
  styleUrl: './class-list-page.scss',
})
export class ClassListPage {
  readonly #store = inject(ClassListStore);
  readonly #dialog = inject(MatDialog);
  readonly #viewContainer = inject(ViewContainerRef);
  readonly #notifier = inject(Notifier);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  #left = false;

  /** `?period=recent`: the second tab. */
  readonly period = input<string>();

  protected readonly current = computed<ClassPeriod>(() => (this.period() === 'recent' ? 'RECENT' : 'UPCOMING'));
  /** Each tab starts on its first page. */
  protected readonly page = linkedSignal({ source: () => this.current(), computation: () => 0 });
  protected readonly classes = this.#store.list(computed(() => ({ period: this.current(), page: this.page() })));
  protected readonly other = this.#store.count(computed(() => (this.current() === 'RECENT' ? 'UPCOMING' : 'RECENT')));

  protected readonly pageSize = PAGE_SIZE;
  protected readonly columns = ['title', 'starts', 'teacher', 'booked', 'waiting', 'status', 'actions'];
  private readonly list = viewChild<unknown, ElementRef<HTMLElement>>('list', { read: ElementRef });
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 859.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  readonly #total = computed(() => (this.classes.hasValue() ? this.classes.value().page.totalElements : null));
  readonly #otherTotal = computed(() => (this.other.hasValue() ? this.other.value().page.totalElements : null));
  protected readonly tabs = computed(() => {
    const recent = this.current() === 'RECENT';
    const count = (label: string, total: number | null) => (total === null ? label : `${label} (${total})`);
    return [
      {
        label: count('Upcoming', recent ? this.#otherTotal() : this.#total()),
        query: {},
        current: !recent,
      },
      {
        label: count('Last 30 days', recent ? this.#total() : this.#otherTotal()),
        query: { period: 'recent' },
        current: recent,
      },
    ];
  });
  protected readonly isFirstLoad = computed(() => this.classes.isLoading() && !this.classes.hasValue());
  protected readonly errorReference = computed(() => toProblem(this.classes.error())?.correlationId);
  /** "No classes yet" only when neither tab has any (AC-11.3). */
  protected readonly emptyHeading = computed(() => {
    if (this.#total() !== 0) return null;
    if (this.#otherTotal() === 0) return 'No classes yet';
    return this.current() === 'RECENT' ? 'No classes in the last 30 days' : 'No upcoming classes';
  });
  protected readonly rows = computed<readonly ClassRow[]>(() => {
    if (!this.classes.hasValue()) return [];
    const now = Date.now();
    return this.classes.value().content.map((item) => toRow(item, now));
  });

  #announced = '';

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    // The result count for screen-reader users (WCAG 4.1.3), only when it changes.
    effect(() => {
      const total = this.#total();
      if (total === null || this.classes.isLoading()) return;
      const text = `${total} ${total === 1 ? 'class' : 'classes'}`;
      const key = `${this.current()} ${text}`;
      if (key !== this.#announced) {
        this.#announced = key;
        untracked(() => this.#notifier.announce(text));
      }
    });
    // The last row of a later page has gone: show the page before.
    effect(() => {
      if (!this.classes.hasValue() || this.classes.isLoading()) return;
      const { content, page } = this.classes.value();
      if (content.length === 0 && page.number > 0) this.page.set(Math.max(0, page.totalPages - 1));
    });
  }

  protected changePage(event: PageEvent): void {
    this.page.set(event.pageIndex);
  }

  protected trackById(_index: number, row: ClassRow): string {
    return row.id;
  }

  /** The retry button goes while loading: focus moves to the heading (WCAG 2.4.3). */
  protected retry(): void {
    this.classes.reload();
    this.other.reload();
    this.#focusHeading();
  }

  /** `opener`: the row's menu button. The menu item that was pressed is gone by the time the dialog closes. */
  protected confirmDelete(row: ClassRow, opener: MatMenuTrigger): void {
    const dialog = this.#dialog.open<DeleteClassDialog, DeleteClassData>(DeleteClassDialog, {
      data: {
        classId: row.id,
        title: row.title,
        removed: () => this.#removed(row.id),
        stale: () => this.#reload(),
      },
      // So that the dialog sees this page's store.
      viewContainerRef: this.#viewContainer,
      restoreFocus: false,
      width: '32rem',
      maxWidth: 'calc(100vw - 32px)',
    });
    // A removed row moves the focus on to the list (see `#removed`).
    dialog.afterClosed().subscribe(() => opener.focus());
  }

  /** The answer can come after the person has left: then there is nothing here to change or to focus. */
  #reload(): void {
    if (this.#left) return;
    this.classes.reload();
    this.other.reload();
  }

  #removed(id: string): void {
    if (this.#left) return;
    const othersStay = this.rows().some((row) => row.id !== id);
    if (this.classes.hasValue()) {
      this.classes.value.update((value) =>
        value ? { ...value, content: value.content.filter((item) => item.id !== id) } : value,
      );
    }
    this.#reload();
    // The row and its menu are gone: the list takes focus, or the heading when nothing is left in it.
    afterNextRender(
      () => {
        const list = othersStay ? this.list()?.nativeElement : undefined;
        if (list) list.focus();
        else this.#focusHeading();
      },
      { injector: this.#injector },
    );
  }

  #focusHeading(): void {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }
}

function toRow(item: StaffClassListItem, now: number): ClassRow {
  const start = studioParts(item.startAt);
  const near = [
    ['Today', studioParts(new Date(now)).dayKey],
    ['Tomorrow', studioParts(new Date(now + 86_400_000)).dayKey],
  ].find(([, day]) => day === start.dayKey);
  const day = formatStudioDay(item.startAt);
  const clock = `${start.clock} ${start.zone}`;
  return {
    id: item.id,
    title: item.title,
    length: keepTogether(formatDuration(item.durationMinutes)),
    teacher: item.teacherName,
    starts: keepTogether(`${near ? near[0] : day}, ${clock}`),
    date: near ? keepTogether(day) : null,
    booked: `${item.confirmedCount} / ${item.capacity} booked`,
    waiting: `${item.waitingCount} waiting`,
    status: statusOf(item),
    canEdit: !item.started && item.status === 'SCHEDULED',
    canDelete: item.confirmedCount === 0 && item.waitingCount === 0,
  };
}

function statusOf(item: StaffClassListItem): ClassRow['status'] {
  if (item.status === 'CANCELLED') return { label: 'Cancelled', tone: 'neutral', icon: 'close' };
  if (item.started) return { label: 'Ended', tone: 'neutral' };
  if (item.confirmedCount >= item.capacity) return { label: 'Full', tone: 'warning' };
  return { label: 'Scheduled', tone: 'success' };
}
