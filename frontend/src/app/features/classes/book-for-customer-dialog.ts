import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  Signal,
  ViewContainerRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { FormField, debounce, form, maxLength, readonly } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import type { CustomerMatch, Roster, RosterWaitlistEntry } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { openingGuard } from '../../shared/ui/confirm-dialog/opening-guard';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { Field } from '../../shared/ui/field/field';
import { formatShortStudioDate, keepTogether } from '../../shared/util/studio-date';
import { textLength } from '../../shared/util/text-length';
import { MIN_QUERY, StaffBookingStore, StaffChange } from './staff-booking-store';

/** Who the page's lists show: who is booked, and who waits at which place. */
export interface KnownCustomers {
  readonly booked: ReadonlySet<string>;
  readonly waiting: ReadonlyMap<string, number>;
}

export interface BookForCustomerData {
  readonly classId: string;
  readonly classInfo: Signal<Roster['classInfo'] | undefined>;
  readonly known: Signal<KnownCustomers>;
  /** Who waits, read now. */
  readonly readWaiting: (classId: string) => Promise<readonly RosterWaitlistEntry[]>;
  /** Booked or added: the page says `message`. Also after the dialog was closed. */
  readonly done: (message: string) => void;
  /** Another member of staff has signed in: the dialog has gone, and the page says this. */
  readonly switched: (message: string) => void;
  /** What the page shows may be out of date: read it again. */
  readonly stale: () => void;
}

/** The class, who is booked and who waits, as just read. */
type ClassNow = Roster & { readonly waiting: readonly RosterWaitlistEntry[] };

interface Notice {
  readonly text: string;
  readonly unsure: boolean;
  /** What was asked has changed: nothing has gone wrong. */
  readonly warn?: boolean;
}

/** At most this many come back (searchCustomers). */
const MOST = 10;

export function openBookForCustomer(
  dialog: MatDialog,
  data: BookForCustomerData,
  viewContainerRef: ViewContainerRef,
): MatDialogRef<BookForCustomerDialog> {
  return dialog.open<BookForCustomerDialog, BookForCustomerData>(BookForCustomerDialog, {
    data,
    // So that the dialog sees the page's store.
    viewContainerRef,
    restoreFocus: false,
    width: '35rem',
    maxWidth: 'calc(100vw - 32px)',
    panelClass: 'sheet-dialog',
  });
}

/**
 * SCR-14 (US-24): find an Active customer and book them a seat, or a waitlist place while the class is full. The class
 * and its lists are read again before anything is sent; where that changes what the button does, it is said first and
 * asked again. A lost answer is read back. No name or search term leaves this dialog except in what the page shows.
 */
@Component({
  selector: 'app-book-for-customer-dialog',
  imports: [
    FormField,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    EmailText,
    Field,
  ],
  host: { class: 'opening', '[class.opening]': 'guard.opening()' },
  templateUrl: './book-for-customer-dialog.html',
  styleUrl: './book-for-customer-dialog.scss',
})
export class BookForCustomerDialog {
  protected readonly data = inject<BookForCustomerData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<BookForCustomerDialog>>(MatDialogRef);
  readonly #store = inject(StaffBookingStore);
  readonly #actions = inject(ActionsUnderWay);
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #announcer = inject(LiveAnnouncer);
  #finished = false;
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #askedBy = this.#auth.user()?.id ?? '';
  #closed = false;
  /** Sent, and not answered for. */
  #inFlight = false;

  protected readonly guard = openingGuard(this.#ref);
  protected readonly busy = signal(false);
  private readonly model = signal({ q: '' });
  protected readonly searchForm = form(this.model, (path) => {
    debounce(path.q, 300);
    maxLength(path.q, 100);
    // What is being booked stays what is shown.
    readonly(path.q, { when: () => this.busy() });
  });
  protected readonly results = this.#store.search(computed(() => this.model().q));
  protected readonly matches = computed(() => (this.results.hasValue() ? this.results.value().content : []));
  /** What is said of the search: how many, or what is still needed (AC-24.3, AC-24.5). */
  protected readonly found = computed(() => {
    const length = textLength(this.model().q.trim());
    if (length === 0) return '';
    if (length < MIN_QUERY) return 'Type at least 3 letters';
    if (this.results.isLoading()) return 'Searching…';
    if (!this.results.hasValue()) return '';
    const count = this.matches().length;
    if (count === 0) {
      return 'No customer found. Check the spelling, with any accents, or search by email address. New customers need to sign up themselves.';
    }
    if (count === 1) return '1 customer found';
    const more = count === MOST ? `. Only the first ${MOST} are shown: type more to narrow it.` : '';
    return `${count} customers found${more}`;
  });
  /** The field's own hint says it already: then it is only announced (D12). */
  protected readonly tooShort = computed(() => textLength(this.model().q.trim()) < MIN_QUERY);
  /** Gone with the search it was chosen from. */
  protected readonly chosen = linkedSignal<string, CustomerMatch | null>({
    source: () => this.model().q.trim(),
    computation: () => null,
  });

  /**
   * The class as last read, here or by the page. A read of the page's that fails leaves what was read before: the button
   * must go on doing something.
   */
  protected readonly info = linkedSignal<Roster['classInfo'] | undefined, Roster['classInfo'] | undefined>({
    source: () => this.data.classInfo(),
    computation: (now, previous) => now ?? previous?.value,
  });
  /** The server has said that the waitlist is closed; this device's clock isn't asked (ADR-003). */
  protected readonly waitlistClosed = signal(false);
  /** `blocked`: nothing left to do but close. */
  protected readonly blocked = signal<string | null>(null);
  protected readonly notice = signal<Notice | null>(null);

  protected readonly action = computed<StaffChange>(() => (isFull(this.info()) ? 'wait' : 'book'));
  protected readonly classLine = computed(() => {
    const info = this.info();
    if (!info) return '';
    const left = info.capacity - info.confirmedCount;
    // Nothing can be booked any more: no word of seats. A closed waitlist is said once, by the notice where there is one.
    const seats = this.blocked()
      ? ''
      : !isFull(info)
        ? `${left}\u00a0${left === 1 ? 'seat' : 'seats'}\u00a0left.`
        : this.waitlistClosed()
          ? this.notice()
            ? 'Full.'
            : 'Full. The waitlist has closed.'
          : `Full. Waitlist closing time: ${formatShortStudioDate(info.promotionCutoff)}.`;
    return keepTogether(`Class: ${info.title}, ${formatShortStudioDate(info.startAt)}. ${seats}`.trim());
  });
  /** What the page's lists show of the customer chosen (AC-24.4). */
  protected readonly already = computed(() => {
    const chosen = this.chosen();
    if (!chosen) return null;
    const known = this.data.known();
    if (known.booked.has(chosen.id)) {
      return { text: `${chosen.name} is already booked for this class`, stops: true };
    }
    const position = known.waiting.get(chosen.id);
    if (position === undefined) return null;
    const text = `${chosen.name} is number ${position} on the waitlist for this class.`;
    // A free seat can still be booked for somebody who waits (AC-29.4).
    return { text, stops: this.action() === 'wait' };
  });
  /** What is said of the last press; "Try again" goes with the button it names, once the lists hold the customer. */
  protected readonly shownNotice = computed(() => {
    const notice = this.notice();
    return notice?.unsure && this.already()?.stops ? null : notice;
  });
  protected readonly primary = computed(() => {
    const chosen = this.chosen();
    if (!chosen || !this.info() || this.blocked() || this.already()?.stops) return null;
    if (this.action() === 'book') {
      return { label: this.busy() ? 'Booking…' : `Book ${chosen.name}` };
    }
    if (this.waitlistClosed()) return null;
    return { label: this.busy() ? 'Adding…' : `Add ${chosen.name} to the waitlist` };
  });

  constructor() {
    // From the moment it is closed, not only once it has faded out.
    this.#ref.beforeClosed().subscribe(() => (this.#closed = true));
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
    // What the search came to is brought into view: with large text it can stand below the window, or behind the
    // buttons at the foot of the sheet, and the search would seem to do nothing.
    afterRenderEffect(() => {
      const said = [this.found(), this.matches(), this.results.error(), this.already()];
      untracked(() => {
        // A notice has its own place in view.
        if (said.some(Boolean) && !this.shownNotice() && !this.blocked() && !this.busy()) this.#revealOutcome();
      });
    });
    // Somebody else has signed in: what was typed was the other person's.
    effect(() => {
      const user = this.#auth.user();
      untracked(() => {
        // While a press is under way, it is dealt with where its answer arrives.
        if (user?.id !== this.#askedBy && !this.busy()) this.#switched();
      });
    });
  }

  protected choose(match: CustomerMatch): void {
    if (this.busy()) return;
    this.chosen.set(match);
    this.notice.set(null);
  }

  protected searchAgain(): void {
    this.#focusSearch();
    this.results.reload();
  }

  protected async send(): Promise<void> {
    const chosen = this.chosen();
    const info = this.info();
    if (!chosen || !info || this.busy() || this.guard.opening() || !this.primary()) return;
    const action = this.action();
    this.busy.set(true);
    this.notice.set(null);
    const announced = this.#announcer.announce(action === 'book' ? 'Booking…' : 'Adding to the waitlist…', 'polite');
    try {
      await this.#actions.during(() => this.#send(action, chosen, info));
    } finally {
      this.#inFlight = false;
      this.busy.set(false);
      // After `announced`: the text is written with a short delay, so clearing sooner could be undone by it. Once this is
      // finished the text is the page's: after a fast answer clearing would take the result away.
      if (!this.#finished) void announced.then(() => this.#announcer.clear());
    }
  }

  async #send(action: StaffChange, chosen: CustomerMatch, shown: Roster['classInfo']): Promise<void> {
    const { classId } = this.data;
    const lost = (change: StaffChange) => this.#store.unsure(this.#askedBy, change, classId, chosen.id);
    const notDone = (what: string) => this.#notDone(action, chosen, what);

    const answered = await this.#auth.refresh();
    if (answered && !this.#auth.user()) {
      this.#ref.close();
      await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
      return;
    }
    if (this.#switched()) return;
    if (!answered) return notDone('Something went wrong, so nothing was sent.');

    // What is sent is what was shown: read again first.
    let now: ClassNow;
    try {
      now = await this.#read();
    } catch {
      if (!this.#switched()) notDone('We couldn’t check the class, so nothing was sent.');
      return;
    }
    if (this.#switched()) return;
    if (this.#there(now, chosen)) return;
    this.info.set(now.classInfo);
    const { classInfo } = now;
    if (classInfo.status === 'CANCELLED') return this.#block(chosen, cancelled(classInfo.title));
    if (classInfo.started) return this.#block(chosen, started(classInfo.title));
    // Nothing is sent for a dialog that has been closed.
    if (this.#closed) return notDone('You closed the question, so nothing was sent.');
    if (classInfo.title !== shown.title || classInfo.startAt !== shown.startAt) {
      return this.#askAgain('This class has changed. Nothing was sent. Check the class above, then press again.');
    }
    const nowDoes: StaffChange = isFull(classInfo) ? 'wait' : 'book';
    if (nowDoes !== action) return this.#askAgain(nowDoes === 'wait' ? filledUp(chosen) : cameFree(chosen));

    const wasLost = lost(action);
    this.#store.remember(this.#askedBy, action, classId, chosen.id, true);
    this.#inFlight = true;
    try {
      if (action === 'book') {
        await this.#store.book(classId, chosen.id);
        this.#settle(action, chosen);
        if (this.#switched()) return;
        this.#finish(booked(chosen));
      } else {
        const position = await this.#store.wait(classId, chosen.id);
        this.#settle(action, chosen);
        if (this.#switched()) return;
        this.#finish(`${chosen.name} is number ${position} on the waitlist.`);
      }
    } catch (error) {
      // A refusal settles this request, never an earlier one.
      const refused = error instanceof ApiError && (isBusy(error) || !isOutcomeUnknown(error));
      if (refused && !wasLost) this.#settle(action, chosen);
      if (this.#switched()) return;
      await this.#fail(error, action, chosen);
    }
  }

  async #fail(error: unknown, action: StaffChange, chosen: CustomerMatch): Promise<void> {
    if (!(error instanceof ApiError)) throw error;
    const notDone = (what: string) => this.#notDone(action, chosen, what);
    if (isBusy(error)) return notDone('The booking system is busy. Try again in a moment.');
    if (isOutcomeUnknown(error)) return this.#readBack(error, action, chosen);
    // A CSRF refusal is not a sign-out: nothing was done, and a retry uses a new token.
    if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
    else if (error.status === 401 || error.status === 403) return this.#ref.close();
    if (error.status === 404) return this.#block(chosen, 'We can’t find this class any more.');
    const title = this.info()?.title ?? 'This class';
    switch (error.problem?.type.split('/').pop()) {
      case 'already-booked':
        return this.#refusedAs(action, chosen, `${chosen.name} is already booked for this class`);
      case 'already-waiting':
        return this.#refusedAs(action, chosen, `${chosen.name} is already on the waitlist for this class`);
      case 'class-full':
        await this.#readClass();
        this.info.update((info) => info && { ...info, confirmedCount: Math.max(info.confirmedCount, info.capacity) });
        if (error.problem?.waitlistOpen === false) {
          this.waitlistClosed.set(true);
          return this.#askAgain('This class has just filled up, and its waitlist has closed.');
        }
        return this.#askAgain(filledUp(chosen));
      case 'seats-available':
        await this.#readClass();
        this.info.update((info) => (info && isFull(info) ? { ...info, confirmedCount: info.capacity - 1 } : info));
        return this.#askAgain(cameFree(chosen));
      case 'waitlist-closed':
        this.waitlistClosed.set(true);
        return this.#refusedAs(action, chosen, 'The waitlist for this class has closed.');
      case 'class-started':
        return this.#block(chosen, started(title));
      case 'class-cancelled':
        return this.#block(chosen, cancelled(title));
      case 'customer-not-active':
        this.chosen.set(null);
        this.results.reload();
        this.#focusSearch();
        return this.#say({
          text: `${chosen.name} can’t be booked: their account isn’t active.`,
          unsure: false,
        });
      default:
        return notDone('Something went wrong. Try again.');
    }
  }

  /** No answer: the lists say whether it happened. */
  async #readBack(error: ApiError, action: StaffChange, chosen: CustomerMatch): Promise<void> {
    const doing = action === 'book' ? 'booking' : 'adding to the waitlist';
    const what = error.status === 0 ? `We lost the connection while ${doing}.` : `Something went wrong while ${doing}.`;
    this.data.stale();
    let now: ClassNow;
    try {
      now = await this.#read();
    } catch {
      if (!this.#switched()) this.#say({ text: `${what} ${unconfirmed(action, chosen)}`, unsure: true });
      return;
    }
    if (this.#switched()) return;
    if (this.#there(now, chosen)) return;
    this.info.set(now.classInfo);
    const shows = action === 'book' ? 'as booked' : 'on the waitlist';
    this.#say({
      text: `${what} ${chosen.name} doesn’t show ${shows}. Try again: we’ll check first, so nothing is done twice.`,
      unsure: true,
    });
  }

  /**
   * Whether the lists already hold the customer, and then what is said of it. Success is claimed only for an entry that
   * staff made, after a try of ours that got no answer: one the customer made themselves proves nothing (PD-38).
   */
  #there(now: ClassNow, chosen: CustomerMatch): boolean {
    const booking = now.bookings.find((each) => each.customer?.id === chosen.id);
    const entry = now.waiting.find((each) => each.customer?.id === chosen.id);
    const lost = (change: StaffChange) => this.#store.unsure(this.#askedBy, change, this.data.classId, chosen.id);
    const checked = ' No answer came back at first, so we checked.';
    if (booking) {
      if (booking.source === 'STAFF' && lost('book')) {
        this.#settle('book', chosen);
        this.#finish(`${booked(chosen)}${checked}`);
      } else {
        this.#refused(`${chosen.name} is already booked for this class`);
      }
      return true;
    }
    if (!entry) return false;
    if (entry.source === 'STAFF' && lost('wait')) {
      this.#settle('wait', chosen);
      this.#finish(`${chosen.name} is number ${entry.position} on the waitlist.${checked}`);
      return true;
    }
    // A free seat can be booked for somebody who waits; a second place can't be had.
    if (!isFull(now.classInfo)) return false;
    this.#refused(`${chosen.name} is already on the waitlist for this class`);
    return true;
  }

  /** The lists hold them already: the page shows it too. */
  #refused(text: string): void {
    this.data.stale();
    this.#say({ text, unsure: false });
    this.#focusClose();
  }

  /** A refusal in the server's words; after an earlier try without an answer, that try may have done it. */
  #refusedAs(action: StaffChange, chosen: CustomerMatch, text: string): void {
    this.data.stale();
    const unsure = this.#store.unsure(this.#askedBy, action, this.data.classId, chosen.id);
    // No "Try again" here: after these there may be no button to press.
    this.#say({ text: unsure ? `${text} ${earlier(chosen)}` : text, unsure });
    this.#focusClose();
  }

  async #read(): Promise<ClassNow> {
    const [roster, waiting] = await Promise.all([
      this.#store.read(this.data.classId),
      this.data.readWaiting(this.data.classId),
    ]);
    return { ...roster, waiting };
  }

  async #readClass(): Promise<void> {
    this.data.stale();
    try {
      const now = await this.#read();
      this.info.set(now.classInfo);
    } catch {
      // What the server's refusal said is applied to what was last read.
    }
  }

  #askAgain(text: string): void {
    this.data.stale();
    this.guard.arm();
    this.#say({ text, unsure: false, warn: true });
    this.#focusClose();
  }

  #block(chosen: CustomerMatch, text: string): void {
    this.data.stale();
    const unsure =
      this.#store.unsure(this.#askedBy, 'book', this.data.classId, chosen.id) ||
      this.#store.unsure(this.#askedBy, 'wait', this.data.classId, chosen.id);
    const said = unsure ? `${text} ${earlier(chosen)}` : text;
    if (this.#closed) return this.#notifier.error(said);
    this.#focusClose();
    this.blocked.set(said);
    this.notice.set(null);
    this.#keepInView('.notice');
  }

  /** Not done, as far as this try goes. After a lost answer, now or before, it may have been. */
  #notDone(action: StaffChange, chosen: CustomerMatch, what: string): void {
    const unsure = this.#store.unsure(this.#askedBy, action, this.data.classId, chosen.id);
    const rest = unsure
      ? `${unconfirmed(action, chosen)}`
      : action === 'book'
        ? `${chosen.name} was not booked.`
        : `${chosen.name} was not added to the waitlist.`;
    this.#say({ text: `${what} ${rest}`, unsure });
  }

  #say(notice: Notice): void {
    if (this.#closed) {
      this.#notifier.error(notice.unsure ? `We’re not sure yet. ${notice.text}` : notice.text);
      return;
    }
    this.notice.set(notice);
    this.#keepInView('.notice');
  }

  #settle(action: StaffChange, chosen: CustomerMatch): void {
    this.#store.remember(this.#askedBy, action, this.data.classId, chosen.id, false);
  }

  /** The dialog closes first, so that the page takes the focus and says the result. */
  #finish(message: string): void {
    this.#finished = true;
    if (this.#closed) return this.data.done(message);
    this.#ref.afterClosed().subscribe(() => this.data.done(message));
    this.#ref.close();
  }

  /** Whether another person is signed in than the one who opened this. Then the dialog goes, with all that was typed. */
  #switched(): boolean {
    const user = this.#auth.user();
    if (user?.id === this.#askedBy) return false;
    const chosen = this.chosen();
    const sent =
      !!chosen &&
      (this.#inFlight ||
        this.#store.unsure(this.#askedBy, 'book', this.data.classId, chosen.id) ||
        this.#store.unsure(this.#askedBy, 'wait', this.data.classId, chosen.id));
    this.#ref.close();
    if (user && user.role !== 'CUSTOMER') {
      const about = sent ? `We’re not sure whether ${chosen.name} was booked or added.` : 'Nothing was booked.';
      this.data.switched(`You’re now signed in as ${user.name}. ${about}`);
    }
    return true;
  }

  /** What was asked has changed or can't be done: focus goes to the safe button. */
  #focusClose(): void {
    // Without scrolling: the notice is what has to be in view, and the buttons stay at the foot of the sheet.
    this.#focus('button.keep', { preventScroll: true });
  }

  #focusSearch(): void {
    this.#focus('#customer-search');
  }

  #focus(selector: string, options?: FocusOptions): void {
    if (this.#closed) return;
    afterNextRender(() => this.#host.nativeElement.querySelector<HTMLElement>(selector)?.focus(options), {
      injector: this.#injector,
    });
  }

  /**
   * Scrolls down just far enough to show what the search says, and never so far that what has the focus leaves the
   * window. Where all of it is in view, nothing moves.
   */
  #revealOutcome(): void {
    const host = this.#host.nativeElement;
    const sheet = host.closest<HTMLElement>('.mat-mdc-dialog-surface');
    const target = ['.failed', '.already:not(:empty)', '.result', '.found:not(:empty):not(.visually-hidden)']
      .map((selector) => host.querySelector<HTMLElement>(selector))
      .find((element) => element);
    const held = host.ownerDocument.activeElement;
    if (!sheet || !target || !(held instanceof HTMLElement) || !host.contains(held)) return;
    const window_ = host.ownerDocument.defaultView;
    const actions = host.querySelector<HTMLElement>('mat-dialog-actions');
    const fixed = actions && window_?.getComputedStyle(actions).position === 'sticky';
    // An on-screen keyboard can leave less of the window than the sheet takes.
    const seen = window_?.visualViewport;
    const bottom = Math.min(
      sheet.getBoundingClientRect().bottom,
      fixed ? actions.getBoundingClientRect().top : Infinity,
      seen ? seen.offsetTop + seen.height : Infinity,
    );
    const hidden = target.getBoundingClientRect().bottom - bottom;
    // The whole bordered box of the field stays, not only the text in it.
    const box = held.closest('mat-form-field') ?? held;
    const room = box.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
    const by = Math.min(hidden, room);
    if (by > 0) sheet.scrollTop += by;
  }

  /** Where the window can't hold the whole dialog, what has to be read is scrolled to (WCAG 1.4.10). */
  #keepInView(selector: string): void {
    afterNextRender(() => this.#host.nativeElement.querySelector(selector)?.scrollIntoView?.({ block: 'nearest' }), {
      injector: this.#injector,
    });
  }
}

const isFull = (info: Roster['classInfo'] | undefined): boolean => !!info && info.confirmedCount >= info.capacity;

// Sent, not delivered: what became of the email isn't known here.
const booked = (customer: CustomerMatch): string => `${customer.name} is booked. We’re sending them an email.`;
const firstName = (customer: CustomerMatch): string => customer.name.split(' ')[0];
const filledUp = (customer: CustomerMatch): string =>
  `This class has just filled up. Add ${firstName(customer)} to the waitlist instead?`;
const cameFree = (customer: CustomerMatch): string => `A seat has come free. Book ${firstName(customer)} instead?`;
const started = (title: string): string => `${title} has started, so nobody can be booked or added to the waitlist.`;
const cancelled = (title: string): string =>
  `${title} has been cancelled, so nobody can be booked or added to the waitlist.`;
const earlier = (customer: CustomerMatch): string =>
  `We’re not sure whether an earlier try for ${customer.name} got through.`;
const unconfirmed = (action: StaffChange, customer: CustomerMatch): string => {
  const done = action === 'book' ? 'booked' : 'added to the waitlist';
  return `We couldn’t confirm whether ${customer.name} was ${done}. Try again: we’ll check first, so nothing is done twice.`;
};
