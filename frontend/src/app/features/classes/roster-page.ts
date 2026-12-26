import { LiveAnnouncer } from '@angular/cdk/a11y';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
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
import type { RosterBooking } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { waitlistClosesAt } from '../../core/booking/waitlist-closing';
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
  formatStudioDay,
  formatTimeRange,
  keepTogether,
  studioParts,
} from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { keepRowFocus } from '../../shared/util/keep-row-focus';
import { CancelClassClosed, openCancelClass } from './cancel-class-dialog';
import { ClassListPlace } from './class-list-place';
import { classStatus } from './class-status';
import { RosterStore, ShownBooking, StaffCancelState } from './roster-store';

interface Row {
  readonly id: string;
  /** "Former customer" once the record is anonymised (AC-37.2). */
  readonly name: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly booked: string;
  readonly cancellable: boolean;
}

/** SCR-13, the bookings section (US-22, US-23) and cancelling the class (US-31). Waitlist and attendance come in 3c. */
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
  ],
  providers: [RosterStore],
  templateUrl: './roster-page.html',
  styleUrl: './roster-page.scss',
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
  /** The tab and page of the list that was left. */
  protected readonly listParams = inject(ClassListPlace).params();
  protected readonly telHref = telHref;

  protected readonly store = inject(RosterStore).open(this.id, this.auth);
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      // In em, so that a larger text size of the browser gets the cards too: names stay whole (Q1).
      .observe('(max-width: 68.74em)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );
  private readonly outcome = viewChild(Outcome);
  private readonly outcomeText = viewChild<ElementRef<HTMLElement>>('outcomeText');
  #question: { readonly ref: MatDialogRef<ConfirmDialog, boolean>; readonly askedBy: string } | null = null;
  #cancelDialog: MatDialogRef<unknown, CancelClassClosed> | null = null;
  /** A cancellation has the class read again, maybe after its question was closed: that can take its button away. */
  #rereading = false;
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
      when: keepTogether(`${formatStudioDay(item.startAt)}, ${formatTimeRange(item.startAt, endAt)}`),
      teacher: item.teacherName,
      booked: `${item.confirmedCount} / ${item.capacity} booked`,
      bookedSpoken: `${item.confirmedCount} of ${item.capacity} booked`,
      price: item.priceUsd ? `${formatPrice(item.priceUsd)}, paid at the studio` : null,
      status: classStatus(item),
      cancelled,
      started: item.started,
    };
  });
  protected readonly rows = computed<readonly Row[]>(() => {
    const data = this.data();
    const view = this.view();
    if (!data || !view) return [];
    const open = !view.started && !view.cancelled;
    return [...data.bookings].sort(byCustomerName).map((booking) => toRow(booking, open));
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
    // Somebody else has signed in, found by a read of this page's own: a customer sees no roster.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (this.#question && user?.id !== this.#question.askedBy) this.#question.ref.close(false);
        if (user && user.role === 'CUSTOMER') void this.#router.navigateByUrl(this.auth.homeUrl());
      });
    });
  }

  /** AC-31.1: the dialog reads the class, asks, and sends (also used by the class list). */
  protected cancelClass(opener: Event): void {
    const view = this.view();
    if (!view || this.#question || this.#cancelDialog || this.busyId()) return;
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
    this.store.clear();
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
    this.classCancelled.set(null);
    const first = row.name.split(' ')[0];
    const ref = this.#dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: `Cancel ${row.name}’s booking for ${view.title}?`,
        message: afterCancelling(first, view.waiting, view.startAt),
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

  /** The button that opened a question can go, e.g. once the class has started: the heading then has the focus (Q1). */
  #keepFocus(): void {
    if (this.#left || this.#document.activeElement !== this.#document.body) return;
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  protected retry(): void {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    this.store.roster.reload();
  }
}

/** What cancelling does, by the state of the class's waitlist (SCR-13; RULE-07, RULE-08). */
function afterCancelling(name: string, waiting: number, startAt: string): string {
  if (waiting === 0) return `${name} will be emailed and the seat becomes free to book.`;
  // Both cases, with the moment that parts them: this device's clock doesn't decide which it is (ADR-003).
  const closes = formatShortStudioDate(waitlistClosesAt(startAt));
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
