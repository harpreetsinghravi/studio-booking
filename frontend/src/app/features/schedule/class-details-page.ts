import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DOCUMENT } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { MyBooking, MyWaitlistEntry } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { CancelBookingStore, CancelState } from '../../core/booking/cancel-booking-store';
import { CancelMessage, cancelHeading } from '../../core/booking/cancel-message';
import { askToCancel } from '../../core/booking/cancel-question';
import { LeaveMessage, leaveHeading } from '../../core/booking/leave-message';
import { askToLeave } from '../../core/booking/leave-question';
import { LeaveState, LeaveWaitlistStore } from '../../core/booking/leave-waitlist-store';
import { toProblem } from '../../core/http/api-error';
import { StudioStore } from '../../core/studio/studio-store';
import type { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { SeatIndicator } from '../../shared/ui/seat-indicator/seat-indicator';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { formatPrice } from '../../shared/util/class-format';
import {
  formatStudioDate,
  formatShortStudioDate,
  formatStudioDay,
  formatTimeRange,
  keepTogether,
  studioParts,
} from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { waitInWords } from '../../shared/util/wait-minutes';
import { ClassBookingStore } from './class-booking-store';
import { ClassDetailsStore } from './class-details-store';
import { WaitlistJoinStore } from './waitlist-join-store';

/** SCR-02 class details, booking, cancelling and the waitlist (US-10, US-18, US-19, US-21, US-26, US-27). */
@Component({
  selector: 'app-class-details-page',
  imports: [
    EmailText,
    RouterLink,
    NgTemplateOutlet,
    MatButtonModule,
    MatProgressBarModule,
    SeatIndicator,
    StatusChip,
    CancelMessage,
    LeaveMessage,
    SlowNotice,
    ErrorState,
    SystemMessage,
  ],
  // "Class not found" takes the heading and the card away: this remembers whether the person was on one of them.
  host: { '(focusin)': 'focusWillGo = isTakenAway($event)' },
  providers: [ClassDetailsStore, ClassBookingStore, CancelBookingStore, WaitlistJoinStore, LeaveWaitlistStore],
  templateUrl: './class-details-page.html',
  styleUrl: './class-details-page.scss',
})
export class ClassDetailsPage {
  /** From the route (withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly studio = inject(StudioStore);
  protected readonly auth = inject(AuthStore);
  readonly #title = inject(Title);
  readonly #meta = inject(Meta);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #injector = inject(Injector);
  readonly #announcer = inject(LiveAnnouncer);
  protected readonly telHref = telHref;
  protected readonly waitInWords = waitInWords;
  protected readonly formatDate = (value: string) => keepTogether(formatStudioDate(value));

  protected readonly resource = inject(ClassDetailsStore).read(this.id);
  protected readonly booking = inject(ClassBookingStore).open(this.id, this.resource, this.auth);
  protected readonly cancelling = inject(CancelBookingStore).open(this.auth, this.id, () => this.#reread());
  protected readonly joining = inject(WaitlistJoinStore).open(this.id, this.resource, this.auth, this.booking);
  protected readonly leaving = inject(LeaveWaitlistStore).open(this.auth, this.id, () => this.#reread());
  readonly #dialog = inject(MatDialog);
  /** The open question, and who it is asked of. */
  #question: { readonly ref: MatDialogRef<ConfirmDialog, boolean>; readonly askedBy: string } | null = null;
  /** How a cancellation from this page ended. */
  protected readonly cancelSaid = computed(() => {
    const state = this.cancelling.state();
    if (!state || state.kind === 'sending' || (state.kind === 'switched' && !this.known())) return null;
    return { state, ...cancelHeading(state) };
  });
  /** A booking that may or may not be cancelled: its chip claims neither. */
  protected readonly cancelUnchecked = computed(() => {
    const state = this.cancelling.state();
    return state?.kind === 'failed' && state.problem === 'unread';
  });
  protected readonly cancelBusy = computed(() => this.cancelling.state()?.kind === 'sending');
  /**
   * How leaving the waitlist from this page ended. Once the waitlist has closed, nothing says that the person is still
   * on it: the note that they got no seat does (D1).
   */
  protected readonly leaveSaid = computed(() => {
    const state = this.leaving.state();
    if (!state || state.kind === 'sending' || this.closedOnThem()) return null;
    if (state.kind === 'switched' && !this.known()) return null;
    return { state, ...leaveHeading(state) };
  });
  /** An answer that left the person waiting, on a class whose waitlist has closed since. */
  protected readonly closedOnThem = computed(() => {
    const kind = this.leaving.state()?.kind;
    const item = this.details();
    return (
      (kind === 'moved' || kind === 'changed' || kind === 'failed') &&
      !!this.entry() &&
      !!item &&
      item.status === 'SCHEDULED' &&
      !item.started &&
      !item.waitlistOpen
    );
  });
  protected readonly leaveBusy = computed(() => this.leaving.state()?.kind === 'sending');
  /** A place that may or may not have been given up: its chip claims neither. */
  protected readonly leaveUnchecked = computed(() => {
    const state = this.leaving.state();
    return state?.kind === 'failed' && state.problem === 'unread';
  });
  /** Teachers and admins cannot book; a visitor is offered signing in. */
  protected readonly viewer = computed(() => {
    if (this.auth.isStaff()) return 'staff';
    return this.auth.isAuthenticated() ? 'customer' : 'visitor';
  });
  protected readonly details = computed(() => (this.resource.hasValue() ? this.resource.value() : null));
  /** AC-10.3: 404 for an unknown id; 400 for an address that cannot be an id at all (an encoded slash). */
  protected readonly notFound = computed(
    () => !!this.resource.error() && [400, 404].includes(this.resource.statusCode() ?? 0),
  );
  protected readonly failed = computed(() => !this.details() && !!this.resource.error() && !this.notFound());
  protected readonly errorReference = computed(() => toProblem(this.resource.error())?.correlationId);

  /** One h1 element in every state, so focus placed on it survives the loading (G1). */
  protected readonly heading = computed(() => {
    if (this.notFound()) return 'Class not found';
    if (this.failed()) return 'We couldn’t load this class';
    return this.details()?.title ?? 'Class details';
  });

  /** The customer's waiting place on this class's waitlist. */
  protected readonly entry = computed((): MyWaitlistEntry | null =>
    this.viewer() === 'customer' && this.booking.state.hasValue() ? this.booking.state.value().waitlistEntry : null,
  );

  protected readonly view = computed(() => {
    const item = this.details();
    if (!item) return null;
    const cancelled = item.status === 'CANCELLED';
    const day = studioParts(item.startAt);
    const full = item.availability === 'FULL';
    return {
      item,
      cancelled,
      started: item.started,
      full,
      /** When the waitlist closes. Whether it has is the server's to say (`waitlistOpen`; ADR-003). */
      cutoff: keepTogether(formatShortStudioDate(item.promotionCutoff)),
      /** The last moment to cancel a seat from the waitlist that is given early enough. */
      earlyCancelBy: keepTogether(formatShortStudioDate(item.cancelByIfBookedNow)),
      /** No seats are offered any more: the page says why at the top, not only in the card. */
      closed: cancelled || item.started,
      date: keepTogether(formatStudioDay(item.startAt)),
      time: keepTogether(formatTimeRange(item.startAt, item.endAt)),
      day: `, ${day.weekday} ${day.day} ${day.month}`,
      price: item.priceUsd ? formatPrice(item.priceUsd) : null,
      cardDay: keepTogether(`, ${day.weekday} ${day.day} ${day.month}`),
      shortDay: keepTogether(`${day.weekday} ${day.day} ${day.month}`),
      startClock: keepTogether(`${day.clock} ${day.zone}`),
      cancelBy: keepTogether(formatStudioDate(item.cancelByIfBookedNow)),
      // "If you book now" says nothing about a class that can't be booked.
      bookable: !cancelled && !item.started && !full,
      paragraphs: item.description.split(/\n\s*\n/).filter((text) => text.trim()),
    };
  });

  /** The card shows "Leave the waitlist": a place, no seat, and a waitlist that is open. */
  protected readonly leaveOffered = computed(() => {
    const view = this.view();
    return !!view && !view.closed && view.item.waitlistOpen && !!this.entry() && !this.booking.booking();
  });

  /** The person's state is being read again after leaving found the place already over: nothing is offered yet. */
  protected readonly reading = signal(false);
  /** The person has, or may just have been given, a seat that isn't on the card yet. */
  protected readonly seated = computed(() => this.reading() || this.leaving.state()?.kind === 'promoted');

  /** A seat is there to be had by this viewer: the card then says "Book". */
  protected readonly offered = computed(() => {
    const view = this.view();
    if (!view?.bookable || this.viewer() === 'staff') return false;
    if (this.viewer() === 'visitor') return true;
    // Not before it is known that this person hasn't booked it already.
    const { kind } = this.booking.phase();
    const held = this.booking.booking() || this.seated();
    return this.booking.state.hasValue() && !held && kind !== 'refused' && kind !== 'already' && kind !== 'waiting';
  });

  /** A full class whose waitlist this viewer may join. */
  protected readonly joinable = computed(() => {
    const view = this.view();
    if (!view?.full || view.closed || !view.item.waitlistOpen || this.viewer() === 'staff') return false;
    if (this.viewer() === 'visitor') return true;
    return this.booking.state.hasValue() && !this.booking.booking() && !this.seated() && !this.entry();
  });

  /** Whether it is known what the signed-in account may do here: what names another account is said once, so it waits. */
  protected readonly known = computed(
    () => this.viewer() !== 'customer' || this.booking.state.hasValue() || !!this.booking.state.error(),
  );

  /**
   * After another account has signed in: whom the next press on this card is for, said with the news (SCR-02). Nothing
   * where that account is offered no button.
   */
  protected readonly nextPress = computed(() => {
    const name = this.auth.user()?.name;
    const view = this.view();
    if (!name || !view) return '';
    if (this.offered()) return `If you book now, the seat will be for ${name}.`;
    if (this.joinable()) return `If you join now, the place will be for ${name}.`;
    if (this.booking.booking()?.cancellableOnline && !view.cancelled && !view.started) {
      return `If you cancel now, it’s ${name}’s booking that is cancelled.`;
    }
    return this.leaveOffered() ? `If you leave now, it’s ${name}’s place that is given up.` : '';
  });

  protected readonly joinLabel = computed(() => {
    const { kind } = this.joining.phase();
    if (kind === 'sending') return 'Joining…';
    return kind === 'failed' || kind === 'limited' ? 'Try again' : 'Join the waitlist';
  });

  /** DI-07: the handset's jump to the card says what is there. */
  protected readonly jumpLabel = computed(() => {
    const view = this.view();
    if (!view) return '';
    const { availability, seatsLeft } = view.item;
    const seats = availability === 'FULL' ? 'Full' : `${seatsLeft} left`;
    const facts = view.price ? `${seats}, ${view.price}` : seats;
    const mine = this.booking.booking();
    if (mine?.source === 'PROMOTION') return 'You have a seat';
    if (mine || this.booking.phase().kind === 'already') return 'You’ve booked this class';
    if (this.offered()) return `Book a seat: ${facts}`;
    if (this.entry() && view.item.waitlistOpen) return 'You’re on the waitlist';
    if (this.joinable()) return 'Class full: join the waitlist';
    return view.price ? `Seats and price: ${facts}` : `Seats: ${facts}`;
  });

  /** The card's one button: what a press does now. */
  protected readonly actionLabel = computed(() => {
    const phase = this.booking.phase();
    if (phase.kind === 'sending') return 'Booking…';
    if (phase.kind === 'failed' || phase.kind === 'limited') return 'Try again';
    return this.view()?.item.cancellableOnlineIfBookedNow ? 'Book a seat' : 'Book anyway';
  });

  /** The FR-32 question is open, also while its answer is being sent. */
  protected readonly asking = computed(() => {
    const phase = this.booking.phase();
    return phase.kind === 'confirming' || (phase.kind === 'sending' && phase.confirmed);
  });

  constructor() {
    const description = this.#meta.getTag('name="description"')?.content;
    let canonical: HTMLLinkElement | undefined;

    // Effect at the boundary: the document's title, description and canonical address follow the class.
    effect(() => {
      const view = this.view();
      const heading = this.heading();
      const studio = this.studio.name();
      if (view) {
        const { item } = view;
        this.#title.setTitle(`${item.title}${view.day} | ${studio}`);
        this.#meta.updateTag({ name: 'description', content: view.paragraphs[0]?.slice(0, 160) ?? item.title });
        canonical ??= this.#document.head.appendChild(this.#document.createElement('link'));
        canonical.rel = 'canonical';
        canonical.href = `${this.#document.location.origin}/classes/${item.id}`;
      } else if (heading !== 'Class details') {
        this.#title.setTitle(`${heading} | ${studio}`);
      }
    });

    // A question asked of one person is not answered by another.
    effect(() => {
      const user = this.auth.user()?.id;
      untracked(() => {
        if (this.#question && user !== this.#question.askedBy) this.#question.ref.close(false);
      });
    });

    // The note that said the person is still waiting has gone: the closed note takes its place and its focus.
    effect(() => {
      if (!this.closedOnThem()) return;
      untracked(() => this.#afterRender(() => this.#focusClosedPlace()));
    });

    // "Class not found" replaces the page with its h1 and card: focus that was there moves to the new h1.
    const injector = this.#injector;
    effect(() => {
      if (!this.notFound()) return;
      afterNextRender(
        () => {
          if (this.focusWillGo && this.#document.activeElement === this.#document.body) {
            this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
          }
        },
        { injector },
      );
    });

    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      canonical?.remove();
      if (description) this.#meta.updateTag({ name: 'description', content: description });
    });
  }

  /** The person's own state and the class, anew. */
  #reread(): void {
    void this.booking.reload();
    void this.booking.refreshClass(this.id());
  }

  protected focusWillGo = false;
  #left = false;

  protected isTakenAway(event: Event): boolean {
    return !!(event.target as HTMLElement).closest('h1, #seats');
  }

  /** The booking goes on when the page is left; focus is only moved on the page itself. */
  protected async book(): Promise<void> {
    if (this.booking.phase().kind === 'sending' || this.#busy()) return;
    // What was said before is over with a new booking.
    this.cancelling.clear();
    this.leaving.clear();
    this.joining.reset();
    await this.booking.book();
    // Left meanwhile (also to the signed-out page): nothing to focus, and nothing to render after.
    if (this.#left) return;
    const { kind } = this.booking.phase();
    this.#afterRender(() => {
      if (kind === 'confirming') {
        const active = this.#document.activeElement;
        if (active === this.#document.body || this.#find('#seats')?.contains(active)) {
          this.#find('#confirm-question')?.focus();
        }
      }
      // The button stays after a failure, and keeps the focus it has.
      else if (kind !== 'idle') this.#focusOutcome(kind === 'failed' || kind === 'limited' ? '.book-button' : null);
    });
  }

  protected async joinWaitlist(): Promise<void> {
    if (this.joining.phase().kind === 'sending' || this.#busy()) return;
    this.cancelling.clear();
    this.leaving.clear();
    this.booking.reset();
    await this.joining.join();
    if (this.#left) return;
    const { kind } = this.joining.phase();
    const stays = kind === 'failed' || kind === 'limited';
    if (kind !== 'idle') this.#afterRender(() => this.#focusOutcome(stays ? '.join-button' : null));
  }

  #busy(): boolean {
    return (
      this.cancelBusy() ||
      this.leaveBusy() ||
      this.joining.phase().kind === 'sending' ||
      this.booking.phase().kind === 'sending'
    );
  }

  protected leave(mine: MyWaitlistEntry): void {
    const askedBy = this.auth.user()?.id;
    if (!askedBy || this.#question || this.#busy()) return;
    const { title, startAt } = mine.classInfo;
    const ref = askToLeave(this.#dialog, title, startAt, mine.position ?? null);
    this.#question = { ref, askedBy };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed && !this.#left) void this.#sendLeave(mine, askedBy);
    });
  }

  async #sendLeave(mine: MyWaitlistEntry, askedBy: string): Promise<void> {
    this.cancelling.clear();
    this.joining.reset();
    this.booking.reset();
    await this.leaving.leave(mine, askedBy);
    if (this.#left) return;
    const state = this.leaving.state();
    if (!state) return;
    this.#applyLeave(state, askedBy);
    const stays = ['failed', 'moved', 'changed'].includes(state.kind);
    this.#afterRender(() => this.#focusOutcome(stays ? '.leave-button' : null));
  }

  /** The card shows what is now known of the place. */
  #applyLeave({ kind, entry }: LeaveState, userId: string): void {
    const id = this.id();
    const hold = (waitlistEntry: MyWaitlistEntry | null) =>
      this.booking.set({ classId: id, booking: null, waitlistEntry });
    switch (kind) {
      case 'left':
        hold(null);
        void this.booking.refreshClass(id);
        return;
      case 'already':
      case 'ended':
      case 'gone':
      case 'promoted':
        void this.#readAfterLeaving(userId);
        void this.booking.refreshClass(id);
        return;
      case 'moved':
      case 'changed':
        hold(entry);
        void this.booking.refreshClass(id);
    }
  }

  /**
   * The place was over before anything was sent: what the person has now (a seat, maybe, booked in another tab or from
   * the waitlist) is read, never assumed. The old place goes at once, also if that read fails.
   */
  async #readAfterLeaving(userId: string): Promise<void> {
    const id = this.id();
    this.booking.set({ classId: id, booking: this.booking.booking(), waitlistEntry: null });
    this.reading.set(true);
    try {
      const mine = await this.booking.readState(id, userId);
      // Booked from the waitlist, and cancelled since on another device (N6).
      if (mine && !mine.booking) this.leaving.seatGone();
    } finally {
      this.reading.set(false);
    }
  }

  protected cancel(mine: MyBooking): void {
    const askedBy = this.auth.user()?.id;
    if (!askedBy || this.#question || this.#busy()) return;
    const ref = askToCancel(this.#dialog, mine.classInfo.title, mine.classInfo.startAt);
    this.#question = { ref, askedBy };
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed && !this.#left) void this.#sendCancel(mine, askedBy);
    });
  }

  async #sendCancel(mine: MyBooking, askedBy: string): Promise<void> {
    this.leaving.clear();
    this.joining.reset();
    await this.cancelling.cancel(mine, askedBy);
    if (this.#left) return;
    const state = this.cancelling.state();
    if (!state) return;
    this.#apply(state);
    this.#afterRender(() => this.#focusOutcome(state.kind === 'failed' ? '.cancel-button' : null));
  }

  /** The card shows what is now known of the booking and of the class. */
  #apply({ kind, booking }: CancelState): void {
    const id = this.id();
    const held = (mine: MyBooking | null) => this.booking.set({ classId: id, booking: mine, waitlistEntry: null });
    switch (kind) {
      case 'cancelled':
      case 'already':
      case 'by-studio':
      case 'class-cancelled':
      case 'not-confirmed':
      case 'gone':
        this.booking.reset();
        held(null);
        void this.booking.refreshClass(id);
        return;
      case 'too-late':
      case 'started':
      case 'changed':
        this.booking.reset();
        held(booking);
        void this.booking.refreshClass(id);
    }
  }

  /** Where the person has gone elsewhere meanwhile, it is announced instead. */
  #focusClosedPlace(): void {
    const note = this.#find('.closed-place');
    if (!note) return;
    const active = this.#document.activeElement;
    if (active === this.#document.body || this.#find('#seats')?.contains(active)) {
      note.focus();
      note.scrollIntoView?.({ block: 'nearest' });
    } else void this.#announcer.announce(note.textContent?.replace(/\s+/g, ' ').trim() ?? '', 'polite');
  }

  /**
   * Focus on the card, or on the button that stays after a failure, with what was said in view. Where the person has
   * gone elsewhere meanwhile, focus stays there: the status and alert regions have said it.
   */
  #focusOutcome(button: string | null): void {
    const active = this.#document.activeElement;
    const card = this.#find('#seats');
    if (!card || (active !== this.#document.body && !card.contains(active))) return;
    if (this.closedOnThem()) return this.#focusClosedPlace();
    const target = button && this.#find(button);
    (target || card).focus();
    this.#showOutcome();
    // At large text on a phone the button's focus can scroll past what went wrong (D12).
    if (target) this.#keepFocusInView();
  }

  protected goBack(): void {
    if (this.booking.phase().kind !== 'confirming') return;
    this.booking.goBack();
    this.#afterRender(() => this.#find('.book-button')?.focus());
  }

  protected checkBooking(): void {
    void this.booking.reload();
    this.#find('#seats')?.focus();
  }

  /** What was said may be above the window: the button that was pressed is at the card's end, the answer at its top. */
  #showOutcome(): void {
    const said = this.#find('.outcome > *') ?? this.#find('.problem > *');
    if (!said) return;
    const { top, bottom } = said.getBoundingClientRect();
    const height = this.#document.documentElement.clientHeight;
    if (top >= 0 && bottom <= height) return;
    // Its heading first: of something above the window, or taller than it, the top is what must be seen.
    said.scrollIntoView?.({ block: top < 0 || bottom - top > height ? 'start' : 'nearest' });
  }

  /** With no room for both, the focus goes to what went wrong: it must not sit below the window's edge (WCAG 2.4.7, Q4). */
  #keepFocusInView(): void {
    const active = this.#document.activeElement;
    if (!active || active.getBoundingClientRect().bottom <= this.#document.documentElement.clientHeight) return;
    const said = this.#find('.problem h3');
    if (!said) return;
    said.tabIndex = -1;
    said.focus({ preventScroll: true });
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }

  #find(selector: string): HTMLElement | null {
    return this.#host.nativeElement.querySelector<HTMLElement>(selector);
  }

  protected retry(): void {
    this.resource.reload();
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  /** The link keeps its `#seats` href; following it would leave the page (`<base href="/">`). */
  protected jumpToCard(event: Event): void {
    event.preventDefault();
    const card = this.#host.nativeElement.querySelector<HTMLElement>('#seats');
    card?.focus();
    card?.scrollIntoView({ block: 'start' });
  }
}
