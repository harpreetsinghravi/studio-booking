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
import type { MyBooking, MyBookingItem, MyItemScope } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { CancelBookingStore, CancelState } from '../../core/booking/cancel-booking-store';
import { CancelMessage, cancelHeading, looksBookable } from '../../core/booking/cancel-message';
import { askToCancel, shortStudioDay } from '../../core/booking/cancel-question';
import { StudioStore } from '../../core/studio/studio-store';
import type { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip, StatusTone } from '../../shared/ui/status-chip/status-chip';
import { formatStudioDate, formatTimeRange, keepTogether, studioParts } from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { MyBookingsStore } from './my-bookings-store';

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
  readonly booking: MyBooking;
  readonly cancelBy: string;
  readonly status: { readonly label: string; readonly tone: StatusTone; readonly icon: string };
}

/** Outcomes after which the booking is no longer in the upcoming list, so they are said above the lists. */
const LEAVES_THE_LIST = [
  'cancelled',
  'already',
  'by-studio',
  'not-confirmed',
  'class-cancelled',
  'gone',
  'switched',
  'signed-out',
];

/** SCR-08 My bookings: upcoming and past, with cancelling (US-20, US-21). The waitlist joins them in 3a. */
@Component({
  selector: 'app-my-bookings-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatProgressBarModule,
    CancelMessage,
    EmptyState,
    ErrorState,
    Outcome,
    SlowNotice,
    StatusChip,
  ],
  providers: [MyBookingsStore, CancelBookingStore],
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
  protected readonly cancelling = inject(CancelBookingStore).open(this.auth, signal('my-bookings'));
  private readonly outcome = viewChild(Outcome);
  private readonly message = viewChild(CancelMessage, { read: ElementRef });
  /** The open question, and who it is asked of. */
  #question: { readonly ref: MatDialogRef<ConfirmDialog, boolean>; readonly askedBy: string } | null = null;
  #left = false;

  protected readonly upcoming = computed(() => this.list.upcoming().flatMap(toRow));
  protected readonly past = computed(() => this.list.past().flatMap(toRow));
  protected readonly isEmpty = computed(() => this.upcoming().length === 0 && this.past().length === 0);

  /** The outcome to show, unless the cancellation is still under way. */
  protected readonly said = computed(() => {
    const state = this.cancelling.state();
    return state && state.kind !== 'sending' ? { state, ...cancelHeading(state) } : null;
  });
  /** The row the outcome stands above: one that is still there to act on. */
  protected readonly saidAt = computed(() => {
    const said = this.said();
    if (!said || LEAVES_THE_LIST.includes(said.state.kind)) return null;
    const id = said.state.booking.id;
    return this.upcoming().some((row) => row.id === id) ? id : null;
  });
  /** A booking that may or may not be cancelled: its chip claims neither (D5). */
  protected readonly uncheckedId = computed(() => {
    const state = this.cancelling.state();
    return state?.kind === 'failed' && state.problem === 'unread' ? state.booking.id : null;
  });
  protected readonly notChecked: Row['status'] = { label: 'Not checked', tone: 'neutral', icon: 'help' };
  /** The booking being cancelled: its button says so. */
  protected readonly busyId = computed(() => {
    const state = this.cancelling.state();
    return state?.kind === 'sending' ? state.booking.id : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    // Signed in or out elsewhere, found by a read of this page's own: nothing of the last person stays here.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (this.#question && user?.id !== this.#question.askedBy) this.#question.ref.close(false);
        if (!user) void this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/bookings' } });
        else if (user.role !== 'CUSTOMER') void this.#router.navigateByUrl(this.auth.homeUrl());
      });
    });
  }

  protected cancel(row: Row): void {
    const askedBy = this.auth.user()?.id;
    if (!askedBy || this.#question || this.busyId()) return;
    const ref = askToCancel(this.#dialog, row.title, row.booking.classInfo.startAt);
    this.#question = { ref, askedBy };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed) void this.#send(row.booking, askedBy);
    });
  }

  async #send(booking: MyBooking, askedBy: string): Promise<void> {
    await this.cancelling.cancel(booking, askedBy);
    if (this.#left) return;
    const state = this.cancelling.state();
    if (!state) return;
    this.#apply(state);
    this.#afterRender(() => this.#tell(state));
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
  #tell(state: CancelState): void {
    const outcome = this.outcome();
    if (!outcome) return;
    const active = this.#document.activeElement;
    const stayed = active === this.#document.body || !!active?.closest(`li[data-id="${state.booking.id}"]`);
    if (stayed) return outcome.focus();
    const text = (this.message()?.nativeElement as HTMLElement | undefined)?.textContent ?? '';
    void this.#announcer.announce(`${cancelHeading(state).heading}. ${text.replace(/\s+/g, ' ').trim()}`, 'polite');
  }

  protected async retry(): Promise<void> {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    await this.list.retry();
  }

  /** Announces what arrived and moves to the first of it. */
  protected async showMore(scope: MyItemScope): Promise<void> {
    const added = await this.list.showMore(scope);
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

/** Bookings only: waitlist entries arrive with joining (3a). */
function toRow(item: MyBookingItem): Row[] {
  const booking = item.booking;
  if (!booking) return [];
  const { classInfo } = booking;
  const start = studioParts(classInfo.startAt);
  return [
    {
      id: booking.id,
      classId: classInfo.id,
      title: classInfo.title,
      day: start.day,
      year: start.year,
      rebookable:
        (booking.status === 'CANCELLED_BY_CUSTOMER' || booking.status === 'CANCELLED_BY_STAFF') &&
        looksBookable(classInfo),
      weekdayMonth: `${start.weekday} ${start.month}`,
      spokenDate: `${start.weekday} ${start.day} ${start.month} ${start.year}`,
      shortDay: shortStudioDay(classInfo.startAt),
      time: keepTogether(formatTimeRange(classInfo.startAt, classInfo.endAt)),
      teacher: classInfo.teacherName,
      booking,
      cancelBy: keepTogether(formatStudioDate(booking.cancelBy)),
      status: statusOf(booking),
    },
  ];
}

function statusOf(booking: MyBooking): Row['status'] {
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
      if (Date.parse(booking.classInfo.endAt) <= Date.now()) {
        return { label: 'Class finished', tone: 'neutral', icon: 'history' };
      }
      if (Date.parse(booking.classInfo.startAt) <= Date.now()) {
        return { label: 'Class started', tone: 'neutral', icon: 'schedule' };
      }
      return { label: 'Booked', tone: 'success', icon: 'check_circle' };
  }
}
