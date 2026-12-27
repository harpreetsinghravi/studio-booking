import { LiveAnnouncer } from '@angular/cdk/a11y';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DOCUMENT,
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
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { AttendanceValue, AttendanceWindow, Roster, RosterBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { toProblem } from '../../core/http/api-error';
import { AppTitleStrategy } from '../../core/layout/app-title-strategy';
import { Notifier } from '../../core/notifications/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { Outcome, OutcomeTone } from '../../shared/ui/outcome/outcome';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { formatPrice } from '../../shared/util/class-format';
import {
  formatShortStudioDate,
  formatStudioDate,
  formatStudioDay,
  formatTimeRange,
  keepTogether,
  studioParts,
} from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { keepRowFocus } from '../../shared/util/keep-row-focus';
import { AttendanceStore, MarkState, PageProblem, Press } from './attendance-store';
import { attendanceWord } from './attendance-words';
import { BookForCustomerDialog, KnownCustomers, openBookForCustomer } from './book-for-customer-dialog';
import { CancelClassClosed, openCancelClass } from './cancel-class-dialog';
import { ClassListPlace } from './class-list-place';
import { classStatus } from './class-status';
import { AttendanceMarkControl } from './components/attendance-mark';
import { RosterWaitlist } from './components/roster-waitlist';
import { RosterStore, ShownBooking, StaffCancelState } from './roster-store';
import { StaffBookingStore } from './staff-booking-store';
import { WaitlistStore } from './waitlist-store';

interface Row {
  readonly id: string;
  /** "Former customer" once the record is anonymised (AC-37.2). */
  readonly name: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly booked: string;
  readonly cancellable: boolean;
  readonly mark: AttendanceValue | null;
}

/** What is said of one person's mark, under their buttons. */
interface MarkNote {
  readonly heading: string;
  readonly tone: OutcomeTone;
  readonly lines: readonly string[];
}

/** How often a class that hasn't started is looked at, once this device's clock says it is time. */
const LOOK_EVERY_MS = 30_000;

/**
 * SCR-13: who is booked (US-22, US-23) and who waits (US-32), attendance after the start (US-33), booking for a customer
 * (US-24) and cancelling the class (US-31).
 */
@Component({
  selector: 'app-roster-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatProgressBarModule,
    EmailText,
    ErrorState,
    Outcome,
    PageHeader,
    SlowNotice,
    StatusChip,
    SystemMessage,
    AttendanceMarkControl,
    RosterWaitlist,
  ],
  providers: [RosterStore, WaitlistStore, AttendanceStore, StaffBookingStore],
  host: { '(document:visibilitychange)': 'readAgain()' },
  templateUrl: './roster-page.html',
  styleUrls: ['./roster-page.scss', './roster-lists.scss'],
})
export class RosterPage {
  /** From the route (withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #dialog = inject(MatDialog);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #notifier = inject(Notifier);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #title = inject(AppTitleStrategy);
  readonly #viewContainer = inject(ViewContainerRef);
  /** The tab and page of the list that was left. */
  protected readonly listParams = inject(ClassListPlace).params();
  protected readonly telHref = telHref;
  protected readonly closedList = [
    { id: 'edit', label: 'Edit class' },
    { id: 'cancel', label: 'Cancel class' },
    { id: 'book', label: 'Book for a customer' },
  ] as const;

  protected readonly store = inject(RosterStore).open(this.id, this.auth);
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      // In em, so that a larger text size of the browser gets the cards too: names stay whole (Q1).
      .observe('(max-width: 68.74em)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );
  /** Read again whenever the roster's numbers change: somebody moved up, joined, or the class was cancelled. */
  readonly #waitlistStore = inject(WaitlistStore);
  protected readonly waitlist = this.#waitlistStore.open(
    this.id,
    this.auth,
    computed(() => {
      const info = this.store.roster.hasValue() ? this.store.roster.value().classInfo : null;
      return info ? `${info.status} ${info.confirmedCount} ${info.waitingCount}` : undefined;
    }),
  );
  protected readonly attendance = inject(AttendanceStore).open(this.id, this.auth, {
    current: computed(() => (this.store.roster.hasValue() ? this.store.roster.value() : null)),
    update: (change) => this.store.roster.update(change),
    reload: () => {
      this.#rereading = true;
      this.store.roster.reload();
    },
    hold: (change) => this.#holdStill(change),
  });
  protected readonly markWord = attendanceWord;
  private readonly outcome = viewChild(Outcome);
  private readonly outcomeText = viewChild<ElementRef<HTMLElement>>('outcomeText');
  #question: { readonly ref: MatDialogRef<ConfirmDialog, boolean>; readonly askedBy: string } | null = null;
  #cancelDialog: MatDialogRef<unknown, CancelClassClosed> | null = null;
  #bookDialog: MatDialogRef<BookForCustomerDialog> | null = null;
  /** What booking for a customer did, or that another account has taken over; another class or person forgets it. */
  protected readonly booked = linkedSignal<string, string | null>({
    source: () => `${this.id()} ${this.auth.user()?.id ?? ''}`,
    computation: () => null,
  });
  protected readonly switchedNotice = linkedSignal<string, string | null>({
    source: () => this.id(),
    computation: () => null,
  });
  /** The class is being read again after an action: that can take away the control that has the focus. */
  #rereading = false;
  /** The booking last marked, so that its buttons stay where they are and the focus stays with it. */
  #marked: string | null = null;
  /** The box about marks that was last said, so that it isn't said again. */
  #markBoxSaid = '';
  /** A correction of the scroll position is on its way: one covers all the changes of that render. */
  #holding = false;
  readonly #changes = inject(ChangeDetectorRef);
  #left = false;
  /** How cancelling the class ended; another class on the page forgets it. */
  protected readonly classCancelled = linkedSignal<string, { message: string; deleted: boolean } | null>({
    source: () => this.id(),
    computation: () => null,
  });

  protected readonly data = computed(() => (this.store.roster.hasValue() ? this.store.roster.value() : null));
  /** 404 for an unknown id; 400 for an address that cannot be an id at all. */
  protected readonly notFound = computed(
    () => !!this.store.roster.error() && [400, 404].includes(this.store.roster.statusCode() ?? 0),
  );
  protected readonly errorReference = computed(() => toProblem(this.store.roster.error())?.correlationId);
  protected readonly view = computed(() => {
    const data = this.data();
    if (!data) return null;
    const item = data.classInfo;
    const endAt = new Date(Date.parse(item.startAt) + item.durationMinutes * 60_000).toISOString();
    const cancelled = item.status === 'CANCELLED';
    return {
      id: item.id,
      title: item.title,
      startAt: item.startAt,
      waiting: item.waitingCount,
      cutoff: item.promotionCutoff,
      when: keepTogether(`${formatStudioDay(item.startAt)}, ${formatTimeRange(item.startAt, endAt)}`),
      teacher: item.teacherName,
      booked: `${item.confirmedCount} / ${item.capacity} booked`,
      bookedSpoken: `${item.confirmedCount} of ${item.capacity} booked`,
      price: item.priceUsd ? `${formatPrice(item.priceUsd)}, paid at the studio` : null,
      status: classStatus(item),
      cancelled,
      started: item.started,
      attendance: attendanceView(cancelled, item.started, data.attendanceWindow),
    };
  });
  protected readonly rows = computed<readonly Row[]>(() => {
    const data = this.data();
    const view = this.view();
    if (!data || !view) return [];
    const open = !view.started && !view.cancelled;
    return [...data.bookings].sort(byCustomerName).map((booking) => toRow(booking, open));
  });

  /** Said, not shown: the buttons show the mark, and a line above the list would move them. */
  protected readonly markSaved = computed(() => {
    const mark = this.attendance.saved();
    if (!mark) return '';
    const said = `${mark.name} marked ${attendanceWord(mark.value)}.`;
    return mark.checked ? `${said} No answer came back at first, so we checked.` : said;
  });
  /** By booking: what is said with that person. */
  protected readonly markNotes = computed(() => {
    const open = this.view()?.attendance?.state === 'open';
    const rows = new Map(this.rows().map((row) => [row.id, row]));
    const notes = new Map<string, MarkNote>();
    for (const state of this.attendance.problems().values()) {
      const row = rows.get(state.bookingId);
      const note = row && markWords(state, row.mark, open);
      if (note) notes.set(state.bookingId, note);
    }
    return notes;
  });
  /** Under the buttons that were pressed, where what happened is said above the lists (it may be off screen). */
  protected readonly markPointers = computed(() => {
    const page = this.attendance.page();
    const pointers = new Map<string, string>();
    for (const { bookingId, unsure } of page?.pressed ?? []) {
      const said = unsure ? 'Not sure it was saved.' : 'Not saved.';
      pointers.set(bookingId, `${said} See the message above the list.`);
    }
    return pointers;
  });
  /** Said above the lists: what holds for the page, and what is said of somebody no longer listed. */
  protected readonly markBox = computed<MarkNote | null>(() => {
    const page = this.attendance.page();
    if (page) return pageWords(page);
    const listed = new Set(this.rows().map((row) => row.id));
    const gone = [...this.attendance.problems().values()].filter((state) => !listed.has(state.bookingId));
    const notes = gone.flatMap((state) => markWords(state, null, false) ?? []);
    return notes.length ? { ...notes[0], lines: notes.flatMap((note) => note.lines) } : null;
  });
  protected readonly markSwitched = computed(() => this.attendance.page()?.kind === 'switched');
  /** Who the lists show, for SCR-14 (AC-24.4). */
  readonly #known = computed<KnownCustomers>(() => {
    const bookings = this.data()?.bookings ?? [];
    const waiting = this.waitlist.entries() ?? [];
    return {
      booked: new Set(bookings.flatMap((booking) => (booking.customer ? [booking.customer.id] : []))),
      waiting: new Map(waiting.flatMap((entry) => (entry.customer ? [[entry.customer.id, entry.position]] : []))),
    };
  });

  protected readonly said = computed(() => {
    const state = this.store.state();
    return state && state.kind !== 'sending' ? { ...words(state), state } : null;
  });
  protected readonly busyId = computed(() => {
    const state = this.store.state();
    return state?.kind === 'sending' ? state.bookingId : null;
  });

  constructor() {
    keepRowFocus(this.rows);
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    // Effect at the boundary: the document's title follows the class.
    effect(() => {
      const view = this.view();
      if (view) untracked(() => this.#title.setOfficeTitle(`Roster: ${view.title}`));
      else if (this.notFound()) untracked(() => this.#title.setOfficeTitle('Page not found'));
    });
    effect(() => {
      if (this.store.roster.isLoading() || !this.#rereading) return;
      this.#rereading = false;
      untracked(() => afterNextRender(() => this.#keepFocus(), { injector: this.#injector }));
    });
    // Whether the class has started is the server's to say; this device's clock only says when to ask.
    const looking = setInterval(() => {
      const data = this.data();
      // Only until the start is noticed: a page that asks on would keep a forgotten session alive.
      if (!data || data.classInfo.started) return;
      if (Date.now() >= Date.parse(data.attendanceWindow.opensAt)) void this.readAgain();
    }, LOOK_EVERY_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(looking));
    // Somebody else has signed in, found by a read of this page's own: a customer sees no roster.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (this.#question && user?.id !== this.#question.askedBy) this.#question.ref.close(false);
        // The dialog closes itself; a mark's outcome names a customer, whom a customer must not see.
        if (user?.role === 'CUSTOMER') this.attendance.clear();
        if (user && user.role === 'CUSTOMER') void this.#router.navigateByUrl(this.auth.homeUrl());
      });
    });
  }

  /**
   * A page left open may not know that its class has started, or what colleagues have marked since. Asked only while the
   * page is seen, of a class that hasn't started or whose marks can still change. Who is signed in is settled first, so
   * that an ended session leads to one page only. A read that fails changes nothing.
   */
  protected async readAgain(): Promise<void> {
    const before = this.data();
    const user = this.auth.user()?.id;
    if (!before || before.classInfo.status === 'CANCELLED') return;
    if (before.classInfo.started && !before.attendanceWindow.open) return;
    if (this.#document.visibilityState !== 'visible' || !this.auth.isStaff()) return;
    const answered = await this.auth.refresh();
    if (this.#left || !answered) return;
    if (!this.auth.user()) {
      await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
      return;
    }
    if (this.auth.user()?.id !== user) return;
    let data: Roster;
    try {
      data = await this.store.peek(before.classInfo.id);
    } catch {
      return;
    }
    // Not over something newer: a read or a change of this page's since, or one on its way.
    if (this.#left || this.data() !== before || this.store.roster.isLoading() || this.auth.user()?.id !== user) return;
    const held = this.#document.activeElement;
    const inside = held instanceof HTMLElement && this.#host.nativeElement.contains(held) ? held : null;
    const row = inside?.closest('[data-booking]')?.getAttribute('data-booking');
    const action = inside?.getAttribute('data-action');
    this.store.roster.set(data);
    if (!inside) return;
    // Focus is moved only where the control that had it has gone, and nothing is scrolled.
    afterNextRender(
      () => {
        if (inside.isConnected || this.#document.activeElement !== this.#document.body) return;
        const host = this.#host.nativeElement;
        // On a narrow screen a closed action stands below the lists: it is followed there, into view.
        const moved = action && host.querySelector<HTMLElement>(`[data-action="${action}"]`);
        if (moved) return moved.focus();
        const name = row && host.querySelector<HTMLElement>(`[data-booking="${row}"] .who`);
        (name || host.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true });
      },
      { injector: this.#injector },
    );
  }

  /**
   * Keeps the buttons the person is at where they are on screen while text comes or goes above them: in every browser,
   * with the browser's own scroll anchoring off for this page. What is measured is their place in the page, so that the
   * person's own scrolling is never undone.
   */
  #holdStill(change: () => void): void {
    const at = this.#document.activeElement?.closest('[data-booking]')?.getAttribute('data-booking') ?? this.#marked;
    const find = () =>
      this.#host.nativeElement.querySelector<HTMLElement>(`[data-booking="${at}"] app-attendance-mark`);
    const placeOf = (element: HTMLElement) => element.getBoundingClientRect().top + this.#scroller(element).scrollTop;
    const found = at && !this.#holding ? find() : null;
    // Buttons that are off screen are not held: the person is reading something else.
    const anchor = found && this.#onScreen(found) ? found : null;
    const before = anchor ? placeOf(anchor) : null;
    change();
    if (before === null) return;
    this.#holding = true;
    // A render follows also where the change changed nothing, so that the measurement doesn't stay pending.
    this.#changes.markForCheck();
    afterNextRender(
      () => {
        this.#holding = false;
        const now = find();
        const moved = now ? placeOf(now) - before : 0;
        if (now && moved) this.#scroller(now).scrollTop += moved;
      },
      { injector: this.#injector },
    );
  }

  #onScreen(element: HTMLElement): boolean {
    const { top, bottom } = element.getBoundingClientRect();
    return bottom > 0 && top < this.#document.documentElement.clientHeight;
  }

  /** The nearest ancestor that scrolls: the back office's content, or the document. */
  #scroller(element: HTMLElement): Element {
    for (let at = element.parentElement; at && at !== this.#document.body; at = at.parentElement) {
      const overflow = this.#document.defaultView?.getComputedStyle(at).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && at.scrollHeight > at.clientHeight) return at;
    }
    return this.#document.scrollingElement ?? this.#document.documentElement;
  }

  /** US-24: SCR-14. The lists are read again as it opens. */
  protected bookForCustomer(): void {
    const view = this.view();
    if (!view || view.started || view.cancelled || this.#bookDialog || this.#question || this.busyId()) return;
    const id = view.id;
    const here = () => !this.#left && this.id() === id;
    this.#forgetOutcomes();
    this.store.roster.reload();
    this.waitlist.reload();
    const ref = openBookForCustomer(
      this.#dialog,
      {
        classId: id,
        classInfo: computed(() => this.data()?.classInfo),
        known: this.#known,
        readWaiting: (classId) => this.#waitlistStore.readAll(classId),
        done: (message) => {
          if (!here()) return this.#notifier.success(message);
          this.booked.set(message);
          // After the focus has gone back to the button: the announcer waits a moment, and no dialog hides it.
          void this.#announcer.announce(message, 'polite');
          this.store.roster.reload();
          this.waitlist.reload();
          this.#rereading = true;
        },
        switched: (message) => {
          if (!here()) return;
          this.switchedNotice.set(message);
          // The message points to the list: it is read again for the person who is here now.
          this.store.roster.reload();
          this.waitlist.reload();
          afterNextRender(() => this.outcome()?.focus(), { injector: this.#injector });
        },
        stale: () => {
          if (!here()) return;
          this.store.roster.reload();
          this.waitlist.reload();
        },
      },
      this.#viewContainer,
    );
    this.#bookDialog = ref;
    ref.afterClosed().subscribe(() => {
      this.#bookDialog = null;
      // Unless the outcome of another account has taken it.
      if (this.#left || this.switchedNotice()) return;
      this.#host.nativeElement.querySelector<HTMLElement>('.book')?.focus();
      this.#keepFocus();
    });
  }

  /** US-33: saved at once. A failure is said with the person, or above the lists where it holds for the page. */
  protected async mark(row: Row, value: AttendanceValue): Promise<void> {
    this.#marked = row.id;
    if (!this.attendance.saving().has(row.id)) {
      this.#holdStill(() => {
        this.booked.set(null);
        this.switchedNotice.set(null);
        this.classCancelled.set(null);
        this.store.clear();
      });
    }
    await this.attendance.mark(row.id, row.name, value, row.mark);
    if (this.#left) return;
    afterNextRender(() => this.#tellMarkBox(), { injector: this.#injector });
  }

  /** The box above the lists is announced; it takes the focus only where the control that had it has gone. */
  #tellMarkBox(): void {
    const box = this.markBox();
    const text = box ? `${box.heading}. ${box.lines.join(' ')}` : '';
    const said = this.#markBoxSaid;
    this.#markBoxSaid = text;
    if (!text || text === said) return;
    if (this.#document.activeElement === this.#document.body) return this.outcome()?.focus();
    void this.#announcer.announce(text, 'polite');
  }

  #forgetOutcomes(): void {
    this.booked.set(null);
    this.switchedNotice.set(null);
    this.classCancelled.set(null);
    this.store.clear();
    this.attendance.clearPage();
  }

  /** AC-31.1: the dialog reads the class, asks, and sends (also used by the class list). */
  protected cancelClass(opener: Event): void {
    const view = this.view();
    if (!view || view.started || this.#question || this.#cancelDialog || this.#bookDialog || this.busyId()) return;
    const id = view.id;
    const button = (opener.currentTarget as HTMLElement | null) ?? null;
    const ref = openCancelClass(this.#dialog, {
      classId: id,
      title: view.title,
      done: (message, deleted) => this.#classCancelled(id, message, deleted),
      stale: () => {
        if (this.#left) return;
        this.store.roster.reload();
        this.#rereading = true;
      },
    });
    this.#cancelDialog = ref;
    ref.afterClosed().subscribe((result) => {
      this.#cancelDialog = null;
      if (result === 'done') return;
      button?.focus();
      this.#keepFocus();
    });
  }

  #classCancelled(id: string, message: string, deleted: boolean): void {
    if (this.#left || this.id() !== id) {
      this.#notifier.success(message);
      return;
    }
    this.#forgetOutcomes();
    this.classCancelled.set({ message, deleted });
    // Cancelled at once (D4): no "Scheduled" and no actions beside the result while the roster is read again.
    if (this.store.roster.hasValue() && !deleted) {
      this.store.roster.value.update(
        (roster) => roster && { ...roster, classInfo: { ...roster.classInfo, status: 'CANCELLED' as const } },
      );
    }
    // A deleted class has no roster to read: the page says so in its place.
    if (!deleted) this.store.roster.reload();
    afterNextRender(
      () => {
        const outcome = this.outcome();
        const active = this.#document.activeElement;
        // Where the person has gone elsewhere meanwhile, it is announced instead.
        if (active === this.#document.body || active?.closest('[pageActions], .page-actions, app-page-header')) {
          outcome?.focus();
        } else void this.#announcer.announce(message, 'polite');
      },
      { injector: this.#injector },
    );
  }

  protected cancel(row: Row): void {
    const askedBy = this.auth.user()?.id;
    const view = this.view();
    if (!askedBy || !view || this.#question || this.busyId()) return;
    this.#forgetOutcomes();
    const first = row.name.split(' ')[0];
    const ref = this.#dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: `Cancel ${row.name}’s booking for ${view.title}?`,
        message: afterCancelling(first, view.waiting, view.cutoff),
        confirmLabel: 'Cancel booking',
        cancelLabel: 'Keep booking',
        destructive: true,
      },
      width: '28rem',
      maxWidth: 'calc(100vw - 32px)',
    });
    this.#question = { ref, askedBy };
    // What is cancelled is what was shown when the question was asked.
    const shown: ShownBooking = { bookingId: row.id, name: row.name, title: view.title, startAt: view.startAt };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed && !this.#left) void this.#send(shown, askedBy);
    });
  }

  async #send(shown: ShownBooking, askedBy: string): Promise<void> {
    await this.store.cancel(shown, askedBy);
    if (this.#left) return;
    const state = this.store.state();
    if (!state) return;
    afterNextRender(() => this.#tell(state), { injector: this.#injector });
  }

  /** Said once: by taking focus, or, where the person has gone elsewhere meanwhile, by announcing it. */
  #tell(state: StaffCancelState): void {
    const outcome = this.outcome();
    if (!outcome) return;
    const active = this.#document.activeElement;
    if (active === this.#document.body || active?.closest(`[data-booking="${state.bookingId}"]`)) {
      return outcome.focus();
    }
    const text = this.outcomeText()?.nativeElement.textContent ?? '';
    void this.#announcer.announce(`${words(state).heading}. ${text.replace(/\s+/g, ' ').trim()}`, 'polite');
  }

  /**
   * The control that had the focus can go, e.g. once the class has started or the window has ended. The person marked
   * last then has it, where they are; else the heading (Q1).
   */
  #keepFocus(): void {
    if (this.#left || this.#document.activeElement !== this.#document.body) return;
    const host = this.#host.nativeElement;
    const row = this.#marked && host.querySelector<HTMLElement>(`[data-booking="${this.#marked}"] .who`);
    if (row) return row.focus({ preventScroll: true });
    const box = this.markBox() && this.outcome();
    if (box) return box.focus();
    host.querySelector<HTMLElement>('h1')?.focus();
  }

  protected retry(): void {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    this.store.roster.reload();
  }
}

/** What cancelling does, by the state of the class's waitlist (SCR-13; RULE-07, RULE-08). */
function afterCancelling(name: string, waiting: number, cutoff: string): string {
  if (waiting === 0) return `${name} will be emailed and the seat becomes free to book.`;
  // Both cases, with the moment that parts them: this device's clock doesn't decide which it is (ADR-003).
  const closes = formatShortStudioDate(cutoff);
  return `${name} will be emailed and the seat goes to the next person on the waitlist. If the waitlist has closed (${closes}), the seat becomes free to book instead.`;
}

// The server answers in booking order. Staff look people up by name; case and accents don't count.
const NAMES = new Intl.Collator('en', { sensitivity: 'base' });

/** By customer name, with former customers last (they keep the order they came in). */
function byCustomerName(a: RosterBooking, b: RosterBooking): number {
  if (!a.customer || !b.customer) return Number(!a.customer) - Number(!b.customer);
  return NAMES.compare(a.customer.name, b.customer.name);
}

function toRow(booking: RosterBooking, open: boolean): Row {
  const at = studioParts(booking.bookedAt);
  return {
    id: booking.bookingId,
    name: booking.customer?.name ?? 'Former customer',
    email: booking.customer?.email ?? null,
    phone: booking.customer?.phone ?? null,
    booked: keepTogether(`${at.weekday} ${at.day} ${at.month}, ${at.clock}`),
    cancellable: open && booking.customer !== null,
    mark: booking.attendance,
  };
}

/** What the attendance column holds, by what the server says of the window (RULE-12; this device's clock isn't asked). */
function attendanceView(cancelled: boolean, started: boolean, window: AttendanceWindow) {
  if (cancelled) return null;
  const closes = keepTogether(formatShortStudioDate(window.closesAt));
  const opens = studioParts(window.opensAt);
  if (window.open) {
    return {
      state: 'open' as const,
      opens: '',
      opensOnCard: '',
      note: `Attendance is open until ${closes}. Until then, teachers and admins can change a mark.`,
    };
  }
  if (!started) {
    return {
      state: 'early' as const,
      opens: keepTogether(`Opens at ${opens.clock} ${opens.zone}`),
      // On a card no column heading says what opens.
      opensOnCard: keepTogether(`Attendance opens at ${opens.clock} ${opens.zone}`),
      note: `Attendance opens at the start and stays open until ${closes}.`,
    };
  }
  return {
    state: 'ended' as const,
    opens: '',
    opensOnCard: '',
    note: `The 7-day window to change attendance ended on ${closes}.`,
  };
}

/** `mark`: what the list shows for them now. `open`: the mark can still be chosen. */
function markWords(state: MarkState, mark: AttendanceValue | null, open: boolean): MarkNote | null {
  const note = problemWords(state, mark, open);
  if (!note || !state.notSent) return note;
  // First, so that "Try again" comes after everything that wasn't saved.
  return { ...note, lines: [`We didn’t send your next choice, ${attendanceWord(state.notSent)}.`, ...note.lines] };
}

function problemWords(state: MarkState, mark: AttendanceValue | null, open: boolean): MarkNote | null {
  const { name } = state;
  const earlier = `We’re not sure whether an earlier mark for ${name} was saved.`;
  switch (state.kind) {
    case 'not-open': {
      const from = state.from ? studioParts(state.from) : null;
      const said = from ? `You can mark attendance from ${from.clock} ${from.zone}` : 'You can’t mark attendance yet.';
      return { heading: 'Not saved', tone: 'error', lines: state.unsure ? [said, earlier] : [said] };
    }
    case 'gone':
      return {
        heading: 'Not saved',
        tone: 'error',
        lines: [`${name}’s booking has been cancelled, so there is nothing to mark.`],
      };
    case 'failed': {
      const still = `${name} is still marked ${attendanceWord(mark)}.`;
      if (state.problem === 'failed' || state.problem === 'busy') {
        // Once the marks can only be read, there is nothing to try again.
        if (!open) return null;
        const lines =
          state.problem === 'failed'
            ? [`${still} Try again.`]
            : [`The booking system is busy. ${still}`, 'Try again in a moment.'];
        return { heading: 'That didn’t save', tone: 'error', lines };
      }
      const lost = state.noAnswer ? 'We lost the connection while saving.' : 'Something went wrong while saving.';
      const again = open ? ' Choose the mark again to send it.' : '';
      return {
        heading: 'We’re not sure yet',
        tone: 'warn',
        lines:
          state.problem === 'unknown'
            ? [lost, `${name} still shows as ${attendanceWord(mark)}.${again}`]
            : [`We couldn’t confirm whether ${name}’s mark was saved.${again}`],
      };
    }
  }
}

/** The choices made while a mark was on its way that were then not sent. */
function notSentWords(pressed: readonly Press[]): string[] {
  return pressed.flatMap(({ name, notSent }) =>
    notSent ? [`We didn’t send ${attendanceWord(notSent)} for ${name}.`] : [],
  );
}

function pageWords(state: PageProblem): MarkNote {
  if (state.kind === 'ended') {
    const until = state.until ? ` ended on ${formatStudioDate(state.until)}.` : ' has ended.';
    return {
      heading: 'Not saved',
      tone: 'error',
      lines: [
        `The 7-day window to change attendance${until}`,
        ...state.pressed
          .filter((press) => press.unsure)
          .map(({ name }) => `We’re not sure whether an earlier mark for ${name} was saved.`),
        ...notSentWords(state.pressed),
      ],
    };
  }
  // Who is signed in now comes before these lines, in the template.
  const unsure = state.pressed.filter((press) => press.unsure);
  const saved = state.pressed.flatMap(({ name, saved }) =>
    saved ? [`${name} was marked ${attendanceWord(saved)}.`] : [],
  );
  return {
    heading: 'A different account is signed in',
    tone: 'warn',
    lines:
      unsure.length || saved.length
        ? [
            ...saved,
            ...unsure.map(({ name }) => `We couldn’t confirm whether ${name}’s mark was saved.`),
            ...notSentWords(state.pressed),
            'Check the list below.',
          ]
        : ['Nothing was changed.'],
  };
}

function words(state: StaffCancelState): { readonly heading: string; readonly tone: OutcomeTone } {
  switch (state.kind) {
    case 'cancelled':
      return { heading: 'Booking cancelled', tone: 'ok' };
    case 'already':
      return { heading: 'Already cancelled', tone: 'info' };
    case 'changed':
      return { heading: 'This class has changed', tone: 'warn' };
    case 'started':
      return state.unsure
        ? { heading: 'We’re not sure yet', tone: 'warn' }
        : { heading: 'Not cancelled', tone: 'error' };
    case 'switched':
      return { heading: 'A different account is signed in', tone: 'warn' };
    case 'failed':
      return state.problem === 'unknown' || state.problem === 'unread'
        ? { heading: 'We’re not sure yet', tone: 'warn' }
        : { heading: 'That didn’t save', tone: 'error' };
    default:
      return { heading: 'Not cancelled', tone: 'error' };
  }
}
