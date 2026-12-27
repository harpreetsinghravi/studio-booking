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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { ClassPeriod, StaffClassListItem } from '../../api/types.gen';
import { toProblem } from '../../core/http/api-error';
import { KEEPS_FOCUS } from '../../core/layout/keeps-focus';
import { Notifier } from '../../core/notifications/notifier';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { formatDuration, formatPrice } from '../../shared/util/class-format';
import { formatStudioDay, keepTogether, studioParts } from '../../shared/util/studio-date';
import { keepRowFocus } from '../../shared/util/keep-row-focus';
import { openCancelClass } from './cancel-class-dialog';
import { ClassListPlace } from './class-list-place';
import { ClassListStore, PAGE_SIZE } from './class-list-store';
import { ClassStatusChip, classStatus } from './class-status';

/** Far beyond any studio's list; a larger number in the address is not a page. */
const MAX_PAGE = 100_000;
/** The shape of an account's id; anything else in the address is no teacher, and isn't sent. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { DeleteClassClosed, DeleteClassData, DeleteClassDialog } from './delete-class-dialog';
import { AppIcon } from '../../shared/ui/icon/app-icon';

interface ClassRow {
  readonly id: string;
  readonly title: string;
  readonly length: string;
  readonly price: string | null;
  readonly teacher: string;
  /** "Tomorrow, 6:30 PM EST", or the full date and time. */
  readonly starts: string;
  /** The date under "Today" and "Tomorrow". */
  readonly date: string | null;
  readonly booked: string;
  readonly bookedSpoken: string;
  readonly waiting: string;
  readonly status: ClassStatusChip;
  /** Scheduled and not started: it can be edited and cancelled. */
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
    AppIcon,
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
  readonly #place = inject(ClassListPlace);
  readonly #router = inject(Router);
  readonly #route = inject(ActivatedRoute);
  readonly #dialog = inject(MatDialog);
  readonly #viewContainer = inject(ViewContainerRef);
  readonly #notifier = inject(Notifier);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  #left = false;

  /** `?period=recent`: the second tab. */
  readonly period = input<string>();
  /** `?page=2`: the second page, so that Back and the form return to it (E-02). */
  readonly page = input<string>();
  /** `?teacher=`: only this teacher's classes. */
  readonly teacher = input<string>();

  protected readonly teacherId = computed(() => {
    const id = this.teacher();
    return id && ID.test(id) ? id : undefined;
  });

  protected readonly current = computed<ClassPeriod>(() => (this.period() === 'recent' ? 'RECENT' : 'UPCOMING'));
  /** The page asked for, from 0. Anything that is not a page number is the first one. */
  protected readonly pageIndex = computed(() => {
    const number = Number(this.page());
    return Number.isInteger(number) && number > 1 && number <= MAX_PAGE ? number - 1 : 0;
  });
  /** What the last delete did. Forgotten when another tab or page is chosen. */
  protected readonly outcome = linkedSignal<string, string | null>({
    source: () => `${this.current()} ${this.teacherId() ?? ''}`,
    computation: () => null,
  });
  protected readonly classes = this.#store.list(
    computed(() => ({ period: this.current(), page: this.pageIndex(), teacherId: this.teacherId() })),
  );
  protected readonly other = this.#store.count(
    computed(() => ({
      period: this.current() === 'RECENT' ? ('UPCOMING' as const) : ('RECENT' as const),
      teacherId: this.teacherId(),
    })),
  );
  protected readonly teachers = this.#store.teachers();
  protected readonly teacherOptions = computed(() =>
    this.teachers.hasValue() ? this.teachers.value().content.map(({ id, name }) => ({ id, name })) : [],
  );
  /** The chosen teacher's name; `null` for none chosen, and for one who isn't on the list (any more). */
  protected readonly teacherName = computed(
    () => this.teacherOptions().find((option) => option.id === this.teacherId())?.name ?? null,
  );
  /** A chosen teacher who isn't an option still shows in the select, without a name. */
  protected readonly unlisted = computed(() => !!this.teacherId() && !this.teacherName());

  protected readonly pageSize = PAGE_SIZE;
  protected readonly columns = ['title', 'starts', 'teacher', 'booked', 'waiting', 'status', 'actions'];
  private readonly outcomeLine = viewChild<ElementRef<HTMLElement>>('outcomeLine');
  private readonly list = viewChild<unknown, ElementRef<HTMLElement>>('list', { read: ElementRef });
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      // Below 1100px the table beside the navigation has no room for the class, its numbers and its menu (D5). In
      // em, so that a larger text size of the browser gets the cards too.
      .observe('(max-width: 68.74em)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  readonly #total = computed(() => (this.classes.hasValue() ? this.classes.value().page.totalElements : null));
  readonly #otherTotal = computed(() => (this.other.hasValue() ? this.other.value().page.totalElements : null));
  protected readonly tabs = computed(() => {
    const recent = this.current() === 'RECENT';
    const count = (label: string, total: number | null) => (total === null ? label : `${label} (${total})`);
    const teacher = this.teacherId();
    return [
      {
        label: count('Upcoming', recent ? this.#otherTotal() : this.#total()),
        query: { teacher },
        current: !recent,
      },
      {
        label: count('Last 30 days', recent ? this.#total() : this.#otherTotal()),
        query: { period: 'recent', teacher },
        current: recent,
      },
    ];
  });
  protected readonly isFirstLoad = computed(() => this.classes.isLoading() && !this.classes.hasValue());
  protected readonly errorReference = computed(() => toProblem(this.classes.error())?.correlationId);
  /** "No classes yet" only when neither tab has any (AC-11.3). */
  protected readonly emptyHeading = computed(() => {
    if (this.#total() !== 0) return null;
    if (this.teacherId()) {
      const who = this.teacherName() ?? 'This teacher';
      return this.current() === 'RECENT'
        ? `${who} has no classes in the last 30 days.`
        : `${who} has no upcoming classes.`;
    }
    if (this.#otherTotal() === 0) return 'No classes yet';
    return this.current() === 'RECENT' ? 'No classes in the last 30 days' : 'No upcoming classes';
  });
  protected readonly rows = computed<readonly ClassRow[]>(() => {
    if (!this.classes.hasValue()) return [];
    const now = Date.now();
    return this.classes.value().content.map((item) => toRow(item, now));
  });

  #announced = '';
  /** The page a press of the pager asked for, until it has arrived or failed. */
  #pagedTo: number | null = null;
  /** A cancellation has the list read again, maybe after its question was closed: that can take its row away. */
  #rereading = false;

  constructor() {
    keepRowFocus(this.rows);
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    // A pager press belongs to the tab and the teacher it was made on.
    effect(() => {
      this.current();
      this.teacherId();
      this.#pagedTo = null;
    });
    // Where the form goes back to.
    effect(() => {
      const period = this.period();
      const page = this.pageIndex();
      const teacher = this.teacherId();
      untracked(() => this.#place.remember({ period, page: page > 0 ? String(page + 1) : undefined, teacher }));
    });
    // The pager goes while its page loads and focus with it (A-01): the first class of the new page takes it.
    effect(() => {
      const failed = !!this.classes.error();
      const arrived = this.classes.hasValue() && !this.classes.isLoading() ? this.classes.value().page : null;
      if (this.#pagedTo === null || this.classes.isLoading()) return;
      if (failed) {
        this.#pagedTo = null;
        untracked(() => this.#afterRender(() => this.#focusHeading()));
      } else if (arrived && arrived.number === this.#pagedTo) {
        if (this.classes.value()?.content.length === 0) {
          // That page has just gone. Below, the last one that exists is asked for: focus and position wait for it.
          this.#pagedTo = arrived.number > 0 ? Math.max(0, arrived.totalPages - 1) : null;
          if (this.#pagedTo === null) untracked(() => this.#afterRender(() => this.#focusHeading()));
          return;
        }
        this.#pagedTo = null;
        const first = arrived.number * arrived.size + 1;
        const last = Math.min(first + arrived.size - 1, arrived.totalElements);
        const said = `Page ${arrived.number + 1} of ${arrived.totalPages}: classes ${first} to ${last} of ${arrived.totalElements}`;
        untracked(() => this.#afterRender(() => this.#readOn(said)));
      }
    });
    effect(() => {
      if (this.classes.isLoading() || !this.#rereading) return;
      this.#rereading = false;
      untracked(() => this.#afterRender(() => this.#keepFocus()));
    });
    // The result count for screen-reader users (WCAG 4.1.3), only when it changes.
    effect(() => {
      const total = this.#total();
      if (total === null || this.classes.isLoading()) return;
      const text = `${total} ${total === 1 ? 'class' : 'classes'}`;
      const key = `${this.current()} ${this.teacherId() ?? ''} ${text}`;
      if (key !== this.#announced) {
        this.#announced = key;
        untracked(() => this.#notifier.announce(text));
      }
    });
    // The last row of a later page has gone: show the page before.
    effect(() => {
      if (!this.classes.hasValue() || this.classes.isLoading()) return;
      const { content, page } = this.classes.value();
      if (content.length === 0 && page.number > 0) {
        untracked(() => this.#showPage(Math.max(0, page.totalPages - 1), true));
      }
    });
  }

  /** A teacher starts at the first page; focus stays on the select. */
  protected chooseTeacher(id: string): void {
    void this.#router.navigate([], {
      relativeTo: this.#route,
      queryParams: { teacher: id || null, page: null },
      queryParamsHandling: 'merge',
      info: KEEPS_FOCUS,
    });
  }

  /** The button goes with the empty list: the select takes the focus. */
  protected showAll(): void {
    this.#host.nativeElement.querySelector<HTMLElement>('#class-teacher')?.focus();
    this.chooseTeacher('');
  }

  protected changePage(event: PageEvent): void {
    this.outcome.set(null);
    this.#pagedTo = event.pageIndex;
    this.#showPage(event.pageIndex);
  }

  #showPage(index: number, replaceUrl = false): void {
    void this.#router.navigate([], {
      relativeTo: this.#route,
      queryParams: { page: index > 0 ? index + 1 : null },
      queryParamsHandling: 'merge',
      replaceUrl,
      info: KEEPS_FOCUS,
    });
  }

  /** Focus on the new page's first class, from where the rest is read and tabbed on; then which page it is. */
  #readOn(said: string): void {
    const active = this.#host.nativeElement.ownerDocument.activeElement;
    // Only if the person has not moved on meanwhile.
    if (!active || active === active.ownerDocument.body) {
      this.#host.nativeElement.querySelector<HTMLElement>('a.title')?.focus({ preventScroll: true });
      this.list()?.nativeElement.scrollIntoView?.({ block: 'start' });
    }
    this.#notifier.announce(said);
  }

  #afterRender(action: () => void): void {
    afterNextRender(action, { injector: this.#injector });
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
    const dialog = this.#dialog.open<DeleteClassDialog, DeleteClassData, DeleteClassClosed>(DeleteClassDialog, {
      data: {
        classId: row.id,
        title: row.title,
        removed: (result) => this.#removed(row.id, result),
        stale: () => this.#reload(),
      },
      // So that the dialog sees this page's store.
      viewContainerRef: this.#viewContainer,
      restoreFocus: false,
      width: '32rem',
      maxWidth: 'calc(100vw - 32px)',
    });
    // After a delete the button goes with its row, and the result takes focus (see `#removed`).
    dialog.afterClosed().subscribe((result) => {
      // AC-14.2: the delete was refused and cancelling was chosen instead.
      if (result === 'cancel-instead') this.cancelClass(row, opener);
      else if (result !== 'removed') opener.focus();
    });
  }

  protected cancelClass(row: ClassRow, opener: MatMenuTrigger): void {
    const dialog = openCancelClass(this.#dialog, {
      classId: row.id,
      title: row.title,
      done: (message, deleted) => this.#cancelled(row.id, message, deleted),
      stale: () => {
        this.#reload();
        this.#rereading = true;
      },
    });
    dialog.afterClosed().subscribe((result) => {
      if (result === 'done') return;
      opener.focus();
      this.#keepFocus();
    });
  }

  /**
   * The row stays, as Cancelled; the result takes focus and is said first, as after a delete. The row says so at once
   * (D4): not only when the list has been read again.
   */
  #cancelled(id: string, message: string, deleted: boolean): void {
    if (this.#left) {
      this.#notifier.success(message);
      return;
    }
    this.outcome.set(message);
    if (this.classes.hasValue()) {
      this.classes.value.update((value) => {
        if (!value) return value;
        const content = deleted
          ? value.content.filter((item) => item.id !== id)
          : value.content.map((item) => (item.id === id ? { ...item, status: 'CANCELLED' as const } : item));
        return { ...value, content };
      });
    }
    this.#reload();
    this.#afterRender(() => this.#tellOutcome(id, message));
  }

  /** The answer can come after the person has left: then there is nothing here to change or to focus. */
  #reload(): void {
    if (this.#left) return;
    this.classes.reload();
    this.other.reload();
  }

  #removed(id: string, result: string): void {
    if (this.#left) {
      this.#notifier.success(result);
      return;
    }
    this.outcome.set(result);
    if (this.classes.hasValue()) {
      this.classes.value.update((value) =>
        value ? { ...value, content: value.content.filter((item) => item.id !== id) } : value,
      );
    }
    this.#reload();
    // The row and its menu are gone: the result takes focus and is said first (SR-04).
    this.#afterRender(() => this.#tellOutcome(id, result));
  }

  /**
   * Focus on the result, where the person is still with the class it is about. Where they have gone elsewhere meanwhile
   * (another dialog, another row), it is announced instead.
   */
  #tellOutcome(id: string, result: string): void {
    const active = this.#host.nativeElement.ownerDocument.activeElement;
    const stayed = !active || active === active.ownerDocument.body || active.getAttribute('data-class') === id;
    if (stayed) this.outcomeLine()?.nativeElement.focus();
    else this.#notifier.announce(result);
  }

  /** The row a question was asked from can go, e.g. once its class has started: the heading then has the focus (Q1). */
  #keepFocus(): void {
    const { activeElement, body } = this.#host.nativeElement.ownerDocument;
    if (!this.#left && activeElement === body) this.#focusHeading();
  }

  #focusHeading(): void {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }
}

function toRow(item: StaffClassListItem, now: number): ClassRow {
  const start = studioParts(item.startAt);
  const today = studioParts(new Date(now)).dayKey;
  const near = [
    ['Today', today],
    ['Tomorrow', nextDay(today)],
  ].find(([, day]) => day === start.dayKey);
  const day = formatStudioDay(item.startAt);
  const clock = `${start.clock} ${start.zone}`;
  return {
    id: item.id,
    title: item.title,
    length: keepTogether(formatDuration(item.durationMinutes)),
    price: item.priceUsd ? formatPrice(item.priceUsd) : null,
    teacher: item.teacherName,
    starts: keepTogether(`${near ? near[0] : day}, ${clock}`),
    date: near ? keepTogether(day) : null,
    booked: `${item.confirmedCount} / ${item.capacity} booked`,
    bookedSpoken: `${item.confirmedCount} of ${item.capacity} booked`,
    waiting: `${item.waitingCount} waiting`,
    status: classStatus(item),
    canEdit: !item.started && item.status === 'SCHEDULED',
    canDelete: item.confirmedCount === 0 && item.waitingCount === 0,
  };
}

/** The calendar day after `dayKey`. Calendar arithmetic: a day is not always 24 hours. */
function nextDay(dayKey: string): string {
  const day = new Date(`${dayKey}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}
