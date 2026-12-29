import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import type { MyBooking, MyBookingItem, MyItemScope, MyWaitlistEntry } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { CancelBookingStore, CancelState } from '../../core/booking/cancel-booking-store';
import { CancelMessage, cancelHeading, looksBookable } from '../../core/booking/cancel-message';
import { askToCancel, shortStudioDay } from '../../core/booking/cancel-question';
import { LeaveMessage, leaveHeading } from '../../core/booking/leave-message';
import { askToLeave } from '../../core/booking/leave-question';
import { LeaveState, LeaveWaitlistStore } from '../../core/booking/leave-waitlist-store';
import { StudioStore } from '../../core/studio/studio-store';
import type { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip, StatusTone } from '../../shared/ui/status-chip/status-chip';
import {
  formatShortStudioDate,
  formatStudioDate,
  formatTimeRange,
  keepTogether,
  studioParts,
} from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { MyBookingsStore } from './my-bookings-store';
import type { IconName } from '../../shared/ui/icon/icon-name';

interface Row {
  readonly id: string;
  readonly classId: string;
  readonly title: string;
  readonly day: string;
  readonly year: string;
  /** A cancelled booking of a class that is still ahead: its title leads back to it (D2). */
  readonly rebookable: boolean;
  readonly weekdayMonth: string;
  readonly spokenDate: string;
  /** "Tue 12 Jan", for the action's name. */
  readonly shortDay: string;
  readonly time: string;
  readonly teacher: string;
  /** A row is either a booking or a waitlist place. */
  readonly booking: MyBooking | null;
  readonly cancelBy: string;
  readonly entry: MyWaitlistEntry | null;
  /**
   * When the waitlist closes, for a place that still waits and can be left; null once it has closed or ended, or its
   * class is past. Whether it has closed is the server's to say (`waitlistOpen`; ADR-003).
   */
  readonly closes: string | null;
  /** The place still waits for the server's closing run, but the server says that the waitlist has closed. */
  readonly closed: boolean;
  readonly status: { readonly label: string; readonly tone: StatusTone; readonly icon: IconName };
}

/** Outcomes after which the row is no longer in the upcoming list, so they are said above the lists. */
const LEAVES_THE_LIST = [
  'cancelled',
  'already',
  'by-studio',
  'not-confirmed',
  'class-cancelled',
  'left',
  'promoted',
  'ended',
  'gone',
  'switched',
  'signed-out',
];

/** SCR-08 My bookings: upcoming and past, with cancelling and leaving a waitlist (US-20, US-21, US-27, US-28). */
@Component({
  selector: 'app-my-bookings-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatProgressBarModule,
    CancelMessage,
    LeaveMessage,
    EmptyState,
    ErrorState,
    Outcome,
    SlowNotice,
    StatusChip,
  ],
  providers: [MyBookingsStore, CancelBookingStore, LeaveWaitlistStore],
  templateUrl: './my-bookings-page.html',
  styleUrl: './my-bookings-page.scss',
})
export class MyBookingsPage {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  readonly #router = inject(Router);
  readonly #dialog = inject(MatDialog);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly telHref = telHref;

  protected readonly list = inject(MyBookingsStore).open(this.auth);
  protected readonly cancelling = inject(CancelBookingStore).open(
    this.auth,
    signal('my-bookings'),
    () => void this.list.reload(),
  );
  protected readonly leaving = inject(LeaveWaitlistStore).open(
    this.auth,
    signal('my-bookings'),
    () => void this.list.reload(),
  );
  private readonly outcome = viewChild(Outcome);
  private readonly message = viewChild('message', { read: ElementRef });
  /** The open question, and who it is asked of. */
  #question: { readonly ref: MatDialogRef<ConfirmDialog, boolean>; readonly askedBy: string } | null = null;
  #left = false;

  protected readonly upcoming = computed(() => this.list.upcoming().flatMap((item) => toRow(item, false)));
  protected readonly past = computed(() => this.list.past().flatMap((item) => toRow(item, true)));
  protected readonly isEmpty = computed(() => this.upcoming().length === 0 && this.past().length === 0);

  /** A seat was told of: whether the person still has it is being read, and nothing is said yet. */
  protected readonly reading = signal(false);
  /** The place the outcome is about still has its "Leave waitlist" button. */
  protected readonly leaveOffered = computed(() => {
    const id = this.leaving.state()?.entry.id;
    return this.upcoming().some((row) => row.id === id && !!row.closes);
  });
  /** The outcome to show, unless the request is still under way. One at a time: a new action forgets the last. */
  protected readonly said = computed(() => {
    if (this.reading()) return null;
    const cancel = this.cancelling.state();
    const leave = this.leaving.state();
    // What names another account is said once, with what that account can do here: not before its lists are read.
    const kind = cancel?.kind ?? leave?.kind;
    if (kind === 'switched' && this.list.status() === 'loading') return null;
    if (cancel && cancel.kind !== 'sending') return { cancel, leave: null, ...cancelHeading(cancel) };
    return leave && leave.kind !== 'sending' ? { cancel: null, leave, ...leaveHeading(leave) } : null;
  });
  /** After another account has signed in: whom the next press on this list is for, where it offers one. */
  protected readonly nextPress = computed(() => {
    const name = this.auth.user()?.name;
    if (!name) return '';
    if (this.cancelling.state()) {
      const offered = this.upcoming().some((row) => row.booking?.cancellableOnline);
      return offered ? `If you cancel now, ${name}’s booking will be cancelled.` : '';
    }
    const offered = this.upcoming().some((row) => row.closes);
    return offered ? `If you leave now, ${name}’s place will be given up.` : '';
  });
  /** The row the outcome stands above: one that is still there to act on. */
  protected readonly saidAt = computed(() => {
    const said = this.said();
    if (!said) return null;
    const kind = said.cancel?.kind ?? said.leave?.kind ?? '';
    if (LEAVES_THE_LIST.includes(kind)) return null;
    const id = said.cancel?.booking.id ?? said.leave?.entry.id;
    return this.upcoming().some((row) => row.id === id) ? (id ?? null) : null;
  });
  /** A booking or a place that may or may not be given up: its chip claims neither (D5). */
  protected readonly uncheckedId = computed(() => {
    const cancel = this.cancelling.state();
    if (cancel?.kind === 'failed' && cancel.problem === 'unread') return cancel.booking.id;
    const leave = this.leaving.state();
    return leave?.kind === 'failed' && leave.problem === 'unread' ? leave.entry.id : null;
  });
  protected readonly notChecked: Row['status'] = { label: 'Not checked', tone: 'neutral', icon: 'help' };
  /** The row being worked on: its button says so, and the others wait (R9). */
  protected readonly busyId = computed(() => {
    const cancel = this.cancelling.state();
    if (cancel?.kind === 'sending') return cancel.booking.id;
    const leave = this.leaving.state();
    return leave?.kind === 'sending' ? leave.entry.id : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    // Signed in or out elsewhere, found by a read of this page's own: nothing of the last person stays here.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (this.#question && user?.id !== this.#question.askedBy) this.#question.ref.close(false);
        if (!user) {
          // Signing out on this page leads to sign-in by itself.
          if (!this.auth.signedOutHere()) {
            void this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/bookings' } });
          }
        } else if (user.role !== 'CUSTOMER') void this.#router.navigateByUrl(this.auth.homeUrl());
      });
    });
  }

  protected cancel(row: Row): void {
    const askedBy = this.auth.user()?.id;
    const booking = row.booking;
    if (!askedBy || !booking || this.#question || this.busyId() || this.reading()) return;
    const ref = askToCancel(this.#dialog, row.title, booking.classInfo.startAt);
    this.#question = { ref, askedBy };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed) void this.#send(booking, askedBy);
    });
  }

  protected leave(row: Row): void {
    const askedBy = this.auth.user()?.id;
    const entry = row.entry;
    if (!askedBy || !entry || this.#question || this.busyId() || this.reading()) return;
    const ref = askToLeave(this.#dialog, row.title, entry.classInfo.startAt, entry.position ?? null);
    this.#question = { ref, askedBy };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed) void this.#sendLeave(entry, askedBy);
    });
  }

  async #sendLeave(entry: MyWaitlistEntry, askedBy: string): Promise<void> {
    this.cancelling.clear();
    await this.leaving.leave(entry, askedBy);
    if (this.#left) return;
    const state = this.leaving.state();
    if (!state) return;
    this.#applyLeave(state);
    if (state.kind === 'promoted') await this.#checkSeat(state.entry, askedBy);
    const now = this.leaving.state();
    if (this.#left || !now) return;
    await this.#listsRead(now.kind);
    this.#afterRender(() => this.#tell(now.entry.id, leaveHeading(now).heading));
  }

  /**
   * The seat may have been cancelled since on another device (R1): what the person has now is read, as the class page
   * does. A read that fails leaves what the server said a moment ago.
   */
  async #checkSeat(entry: MyWaitlistEntry, askedBy: string): Promise<void> {
    this.reading.set(true);
    try {
      const mine = await this.list.classState(entry.classInfo.id);
      // Another person by now: the outcome is already theirs (`switched`, or nothing).
      if (this.auth.user()?.id === askedBy && mine && !mine.booking) this.leaving.seatGone();
    } finally {
      this.reading.set(false);
    }
  }

  #applyLeave(state: LeaveState): void {
    switch (state.kind) {
      case 'left':
      case 'already':
      case 'ended':
        this.list.settleEntry(state.entry);
        // The places behind it move up.
        void this.list.reload();
        return;
      case 'gone':
      case 'promoted':
        this.list.remove(state.entry.id);
        void this.list.reload();
        return;
      case 'moved':
      case 'changed':
        this.list.settleEntry(state.entry);
    }
  }

  async #send(booking: MyBooking, askedBy: string): Promise<void> {
    this.leaving.clear();
    await this.cancelling.cancel(booking, askedBy);
    if (this.#left) return;
    const state = this.cancelling.state();
    if (!state) return;
    this.#apply(state);
    await this.#listsRead(state.kind);
    this.#afterRender(() => this.#tell(state.booking.id, cancelHeading(state).heading));
  }

  /** What is said about another account waits for that account's lists (see `said`). */
  async #listsRead(kind: string): Promise<void> {
    if (kind !== 'switched' || !this.auth.isCustomer()) return;
    await new Promise<void>((resolve) => this.#afterRender(resolve));
    await this.list.settled();
  }

  /** The lists show what is now known, and are then read again. */
  #apply(state: CancelState): void {
    switch (state.kind) {
      case 'cancelled':
      case 'already':
      case 'by-studio':
      case 'class-cancelled':
        this.list.settle(state.booking);
        void this.list.reload();
        return;
      case 'gone':
      case 'not-confirmed':
        this.list.remove(state.booking.id);
        void this.list.reload();
        return;
      case 'too-late':
      case 'started':
      case 'changed':
        this.list.settle(state.booking);
    }
  }

  /** Said once: by taking focus, or, where the person has gone elsewhere meanwhile, by announcing it. */
  #tell(id: string, heading: string): void {
    const outcome = this.outcome();
    if (!outcome) return;
    const active = this.#document.activeElement;
    const stayed = active === this.#document.body || !!active?.closest(`li[data-id="${id}"]`);
    if (stayed) return outcome.focus();
    const text = (this.message()?.nativeElement as HTMLElement | undefined)?.textContent ?? '';
    void this.#announcer.announce(`${heading}. ${text.replace(/\s+/g, ' ').trim()}`, 'polite');
  }

  protected async retry(): Promise<void> {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    await this.list.retry();
  }

  /** Announces what arrived and moves to the first of it. */
  protected async showMore(scope: MyItemScope): Promise<void> {
    const loaded = await this.list.showMore(scope);
    // A place that became a seat has no row of its own: the booking says it.
    const shown = new Set([...this.upcoming(), ...this.past()].map((row) => row.id));
    const added = loaded.filter((id) => shown.has(id));
    if (this.#left || added.length === 0) return;
    const count = added.length;
    void this.#announcer.announce(`${count} more ${count === 1 ? 'booking' : 'bookings'} loaded`, 'polite');
    this.#afterRender(() => {
      const active = this.#document.activeElement;
      if (active !== this.#document.body && !active?.classList.contains('more-button')) return;
      const heading = this.#host.nativeElement.querySelector<HTMLElement>(`li[data-id="${added[0]}"] h3`);
      (heading?.querySelector('a') ?? heading)?.focus();
    });
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}

/** `past`: the server lists it as past, which for a booking or a waiting place means the class has started. */
function toRow(item: MyBookingItem, past: boolean): Row[] {
  const booking = item.booking ?? null;
  const entry = booking ? null : (item.waitlistEntry ?? null);
  // A place that became a seat is shown by its booking.
  const id = booking?.id ?? entry?.id;
  if (!id || entry?.status === 'PROMOTED') return [];
  const { classInfo } = item;
  const start = studioParts(classInfo.startAt);
  const waiting = entry?.status === 'WAITING' && classInfo.status !== 'CANCELLED' && !past;
  const open = waiting && entry.waitlistOpen;
  const offBy = booking
    ? booking.status === 'CANCELLED_BY_CUSTOMER' || booking.status === 'CANCELLED_BY_STAFF'
    : entry?.status === 'LEFT';
  return [
    {
      id,
      classId: classInfo.id,
      title: classInfo.title,
      day: start.day,
      year: start.year,
      rebookable: offBy && looksBookable(classInfo),
      weekdayMonth: `${start.weekday} ${start.month}`,
      spokenDate: `${start.weekday} ${start.day} ${start.month} ${start.year}`,
      shortDay: shortStudioDay(classInfo.startAt),
      time: keepTogether(formatTimeRange(classInfo.startAt, classInfo.endAt)),
      teacher: classInfo.teacherName,
      booking,
      cancelBy: booking ? keepTogether(formatStudioDate(booking.cancelBy)) : '',
      entry,
      closes: open ? keepTogether(formatShortStudioDate(classInfo.promotionCutoff)) : null,
      closed: waiting && !open,
      status: booking ? statusOf(booking, past) : entryStatus(entry?.status, entry?.position, classInfo, open),
    },
  ];
}

function entryStatus(
  status: MyWaitlistEntry['status'] | undefined,
  position: number | null | undefined,
  classInfo: MyBookingItem['classInfo'],
  open: boolean,
): Row['status'] {
  if (status === 'LEFT') return { label: 'Left the waitlist', tone: 'neutral', icon: 'close' };
  if (status === 'CANCELLED_BY_STUDIO' || classInfo.status === 'CANCELLED') {
    return { label: 'Class cancelled', tone: 'neutral', icon: 'close' };
  }
  // Ended as not promoted, or still "waiting" for a class that has started (until the closing run, 3b).
  if (!open) return { label: 'Waitlist closed, no seat', tone: 'neutral', icon: 'close' };
  const label = position ? `Waitlist position ${position}` : 'On the waitlist';
  return { label, tone: 'warning', icon: 'schedule' };
}

function statusOf(booking: MyBooking, past: boolean): Row['status'] {
  switch (booking.status) {
    case 'CANCELLED_BY_CUSTOMER':
      return { label: 'Cancelled by you', tone: 'neutral', icon: 'close' };
    case 'CANCELLED_BY_STAFF':
      return { label: 'Cancelled by the studio', tone: 'neutral', icon: 'close' };
    case 'CANCELLED_BY_STUDIO':
      return { label: 'Class cancelled', tone: 'neutral', icon: 'close' };
    default:
      if (booking.attendance === 'ATTENDED') return { label: 'Attended', tone: 'neutral', icon: 'check' };
      if (booking.attendance === 'NO_SHOW') return { label: 'No-show', tone: 'neutral', icon: 'remove' };
      // "Past", not "finished": the server counts a class as past from its start, and only its clock is asked.
      if (past) return { label: 'Past class', tone: 'neutral', icon: 'history' };
      return { label: 'Booked', tone: 'success', icon: 'check_circle' };
  }
}
