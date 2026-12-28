import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  DOCUMENT,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import type { StaffClass } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { openingGuard } from '../../shared/ui/confirm-dialog/opening-guard';
import { formatShortStudioDate, keepTogether } from '../../shared/util/studio-date';
import { CancelClassStore } from './cancel-class-store';
import { clearIfStillSaid } from '../../shared/util/clear-if-still-said';

export interface CancelClassData {
  readonly classId: string;
  readonly title: string;
  /** The class is cancelled, or gone: the page shows it and says `message`. Also after the dialog was closed. */
  readonly done: (message: string, deleted: boolean) => void;
  /** What the page shows may be out of date: read it again. */
  readonly stale: () => void;
}

/** `done`: the page takes over the focus. */
export type CancelClassClosed = 'done';

/** What the question was about. */
interface Asked {
  readonly title: string;
  readonly startAt: string;
  readonly booked: number;
  readonly waiting: number;
}

export function openCancelClass(dialog: MatDialog, data: CancelClassData) {
  return dialog.open<CancelClassDialog, CancelClassData, CancelClassClosed>(CancelClassDialog, {
    data,
    restoreFocus: false,
    width: '32rem',
    maxWidth: 'calc(100vw - 32px)',
  });
}

/**
 * SCR-13 "Cancel class" (AC-31.1, AC-31.3). The counts are read before the question is asked and again before anything
 * is sent; if they differ, the question is asked again. A lost answer is read back.
 */
@Component({
  selector: 'app-cancel-class-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule],
  host: { class: 'opening', '[class.opening]': 'guard.opening()' },
  template: `
    <h2 mat-dialog-title>Cancel {{ title() }}?</h2>
    <mat-dialog-content>
      <!-- There before it has anything to say, so that the question is said when it arrives. -->
      <div role="status">
        @if (state() === 'checking') {
          <p>Checking who is booked…</p>
        } @else if (state() === 'ready') {
          @if (changed(); as said) {
            <p class="changed">{{ said }}</p>
          }
          @if (!notSure()) {
            <div id="cancel-class-consequence">
              <p>{{ when() }}</p>
              <p class="who">{{ who() }}</p>
              <p>{{ lost() }}</p>
            </div>
          } @else if (!problem()) {
            <p class="who" id="cancel-class-consequence">{{ ifNotCancelled() }}</p>
          }
        }
      </div>
      <div role="alert">
        @if (problem(); as said) {
          <div class="problem" [class.unsure]="said.unsure">
            <p class="problem-heading">{{ said.unsure ? 'We’re not sure yet' : 'Not cancelled' }}</p>
            <p>{{ said.text }}</p>
            @if (notSure() && state() === 'ready') {
              <p class="who" id="cancel-class-consequence">{{ ifNotCancelled() }}</p>
            }
          </div>
        }
      </div>
      @if (busy()) {
        <mat-progress-bar class="dialog-progress" mode="indeterminate" aria-label="Cancelling the class" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        [matButton]="state() === 'ready' && !busy() ? 'filled' : 'text'"
        type="button"
        class="keep"
        [attr.aria-describedby]="state() === 'ready' ? 'cancel-class-consequence' : null"
        mat-dialog-close
        cdkFocusInitial
      >
        {{ state() === 'ready' && !busy() && !notSure() ? 'Keep class' : 'Close' }}
      </button>
      @if (state() === 'unread') {
        <button matButton="filled" type="button" (click)="check()">Try again</button>
      }
      @if (state() === 'ready') {
        <button
          matButton="outlined"
          type="button"
          class="destructive"
          aria-describedby="cancel-class-consequence"
          [disabled]="busy()"
          disabledInteractive
          (click)="cancel()"
        >
          {{ busy() ? 'Cancelling…' : problem() ? 'Try again' : 'Cancel class' }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host(.opening) {
      pointer-events: none;
    }
    h2,
    p {
      overflow-wrap: anywhere;
    }
    p {
      margin: 0 0 var(--space-2);
      color: var(--mat-sys-on-surface);
      font: 400 1rem/1.5rem var(--font-body);
      letter-spacing: normal;
    }
    .who,
    .problem-heading {
      font-weight: 600;
    }
    .changed,
    .problem {
      padding: var(--space-2) var(--space-3);
      border-left: 6px solid var(--mat-sys-error);
    }
    .changed,
    .problem.unsure {
      border-color: var(--c-warn);
      background: var(--c-warn-bg);
    }
    .destructive:not(.mat-mdc-button-disabled) {
      --mat-button-outlined-label-text-color: var(--mat-sys-error);
      --mat-button-outlined-outline-color: var(--mat-sys-error);
    }
  `,
})
export class CancelClassDialog {
  protected readonly data = inject<CancelClassData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<CancelClassDialog, CancelClassClosed>>(MatDialogRef);
  readonly #store = inject(CancelClassStore);
  readonly #actions = inject(ActionsUnderWay);
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #document = inject(DOCUMENT);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #askedBy = this.#auth.user()?.id ?? '';
  #closed = false;
  /** Sent, and not answered for. */
  #inFlight = false;

  protected readonly guard = openingGuard(this.#ref);
  /** `blocked`: nothing left to press but "Close". `unread`: the class could not be read. */
  protected readonly state = signal<'checking' | 'ready' | 'unread' | 'blocked'>('checking');
  protected readonly busy = signal(false);
  /** What is said above the question after it was asked again. */
  protected readonly changed = signal<string | null>(null);
  /** An earlier try got no answer: the question then only says what trying again does (D2). */
  protected readonly notSure = signal(false);
  protected readonly problem = signal<{ readonly text: string; readonly unsure: boolean } | null>(null);
  readonly #asked = signal<Asked | null>(null);
  /** The class's name as last read: it may have been renamed since the list or the roster showed it. */
  readonly #readTitle = signal<string | null>(null);
  protected readonly title = computed(() => this.#readTitle() ?? this.data.title);
  protected readonly when = computed(() => {
    const asked = this.#asked();
    return asked ? `The class is on ${keepTogether(formatShortStudioDate(asked.startAt))}.` : '';
  });
  protected readonly who = computed(() => {
    const asked = this.#asked();
    return asked ? whoIsEmailed(asked.booked, asked.waiting) : '';
  });
  protected readonly lost = computed(() => {
    const asked = this.#asked();
    return asked ? whatIsLost(asked.booked, asked.waiting) : '';
  });
  protected readonly ifNotCancelled = computed(() => {
    const asked = this.#asked();
    return asked ? ifNotCancelled(this.title(), asked.booked, asked.waiting) : '';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
    // Somebody else has signed in: the question was the other person's.
    effect(() => {
      const user = this.#auth.user();
      untracked(() => {
        if (user?.id !== this.#askedBy) this.#switched();
      });
    });
    void this.check();
  }

  protected async check(): Promise<void> {
    // "Try again" goes while the class is read: its focus moves to the button that stays.
    this.#host.nativeElement.querySelector<HTMLElement>('button.keep')?.focus();
    this.state.set('checking');
    this.problem.set(null);
    try {
      const current = await this.#store.read(this.data.classId);
      if (this.#closed || this.#switched()) return;
      if (this.#over(current) || !current) return;
      this.#readTitle.set(current.title);
      this.#asked.set(asked(current));
      this.notSure.set(this.#unsure());
      this.state.set('ready');
      this.#keepInView('h2');
    } catch (error) {
      if (this.#closed || this.#switched()) return;
      // The signed-out or refused page takes over (error interceptor).
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return this.#ref.close();
      this.state.set('unread');
      this.#say(`We couldn’t check who is booked on ${this.title()}.`, this.#unsure());
    }
  }

  protected async cancel(): Promise<void> {
    if (this.busy() || this.guard.opening()) return;
    this.busy.set(true);
    this.changed.set(null);
    this.problem.set(null);
    const announced = this.#announcer.announce('Cancelling the class…', 'polite');
    try {
      await this.#actions.during(() => this.#send());
    } finally {
      this.#inFlight = false;
      clearIfStillSaid(this.#announcer, announced, this.#document, 'Cancelling the class…');
    }
  }

  async #send(): Promise<void> {
    const id = this.data.classId;
    const answered = await this.#auth.refresh();
    if (answered && !this.#auth.user()) {
      this.#ref.close();
      await this.#router.navigate(['/signed-out'], { queryParams: { return: this.#router.url } });
      return;
    }
    if (this.#switched()) return;
    if (!answered) return this.#notCancelled('Something went wrong, so nothing was sent.');

    // What is cancelled is what was shown: read again, and asked again if it differs.
    let current: StaffClass | null;
    try {
      current = await this.#store.read(id);
    } catch {
      if (!this.#switched()) this.#notCancelled('We couldn’t check the class again, so nothing was sent.');
      return;
    }
    if (this.#switched()) return;
    if (this.#over(current) || !current) return;
    const now = asked(current);
    this.#readTitle.set(current.title);
    const before = this.#asked();
    if (JSON.stringify(now) !== JSON.stringify(before)) {
      this.#asked.set(now);
      // Nothing more is sent for a dialog that has been closed.
      if (this.#closed) return this.#notCancelled('Who is booked has changed, so nothing was sent.');
      this.changed.set(whatChanged(before, now));
      this.busy.set(false);
      this.guard.arm();
      this.#focusKeep();
      return this.#keepInView('.changed');
    }

    // Closed while the class was being read: nothing is cancelled for someone who has stepped back.
    if (this.#closed) return this.#notCancelled('You closed the question, so nothing was sent.');

    this.#inFlight = true;
    try {
      const result = await this.#store.cancel(id);
      this.#store.remember(this.#askedBy, id, false);
      if (this.#switched()) return;
      const emailed = result.cancelledBookings + result.cancelledWaitlistEntries;
      this.#finish(`${this.title()} is cancelled.${emailedWords(emailed, now.booked + now.waiting)}`);
    } catch (error) {
      if (this.#switched()) return;
      await this.#fail(error);
    }
  }

  async #fail(error: unknown): Promise<void> {
    if (!(error instanceof ApiError)) throw error;
    const id = this.data.classId;
    if (isBusy(error)) return this.#notCancelled('The booking system is busy. Try again in a moment.');
    if (isOutcomeUnknown(error)) {
      const current = await this.#store.read(id).catch(() => undefined);
      if (this.#switched()) return;
      if (current === null || current?.status === 'CANCELLED') {
        this.#store.remember(this.#askedBy, id, true);
        this.#over(current);
        return;
      }
      this.#store.remember(this.#askedBy, id, true);
      // What "trying again" is said to do is what was last read.
      if (current) {
        this.#readTitle.set(current.title);
        this.#asked.set(asked(current));
      }
      this.data.stale();
      const what =
        error.status === 0 ? 'We lost the connection while cancelling.' : 'Something went wrong while cancelling.';
      return this.#notCancelled(what);
    }
    // A CSRF refusal is not a sign-out: nothing was done, and a retry uses a new token.
    if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
    else if (error.status === 401 || error.status === 403) return this.#ref.close();
    if (error.status === 404) return void this.#over(null);
    if (error.problem?.type.endsWith('/class-started')) return this.#started();
    this.#notCancelled('Something went wrong. Try again.');
  }

  /** Whether there is nothing left to cancel; then says so. */
  #over(current: StaffClass | null): boolean {
    if (current) this.#readTitle.set(current.title);
    if (!current) this.#finish(`${this.title()} has been deleted.`, true);
    else if (current.status === 'CANCELLED') {
      this.#finish(
        this.#unsure()
          ? `${this.title()} is cancelled. Anyone who was booked or waiting is emailed.`
          : `${this.title()} had already been cancelled.`,
      );
    } else if (current.started) this.#started();
    else return false;
    return true;
  }

  #started(): void {
    const message = `${this.title()} has started, so it can’t be cancelled.`;
    this.data.stale();
    if (this.#closed) return this.#notifier.error(message);
    this.state.set('blocked');
    this.busy.set(false);
    this.problem.set({ text: message, unsure: false });
    this.#focusKeep();
  }

  /** Not done, as far as this try goes. After a lost answer, now or before, whether it is cancelled isn't known. */
  #notCancelled(what: string): void {
    const unsure = this.#unsure();
    this.notSure.set(unsure);
    this.busy.set(false);
    this.#say(
      unsure
        ? `${what} We’re not sure whether ${this.title()} was cancelled. Try again: we’ll check first, so nobody is emailed twice.`
        : `${what} ${this.title()} was not cancelled.`,
      unsure,
    );
  }

  #say(text: string, unsure: boolean): void {
    if (this.#closed) return this.#notifier.error(unsure ? `We’re not sure yet. ${text}` : text);
    this.problem.set({ text, unsure });
    this.#keepInView('.problem');
  }

  #unsure(): boolean {
    return this.#store.unsure(this.#askedBy, this.data.classId);
  }

  /** Whether another person is signed in than the one asked. Then nothing more is shown of the question. */
  #switched(): boolean {
    const user = this.#auth.user();
    if (user?.id === this.#askedBy) return false;
    const sent = this.#inFlight || this.#unsure();
    if (this.#inFlight) this.#store.remember(this.#askedBy, this.data.classId, true);
    if (!user || user.role === 'CUSTOMER') {
      this.#ref.close();
      return true;
    }
    const about = sent ? `We’re not sure whether ${this.title()} was cancelled.` : 'Nothing was cancelled.';
    // The dialog was closed meanwhile: what is left to say is said as a notice.
    if (this.#closed) {
      this.#notifier.error(`You’re now signed in as ${user.name}. ${about}`);
      return true;
    }
    this.#focusKeep();
    this.state.set('blocked');
    this.busy.set(false);
    this.changed.set(null);
    this.notSure.set(sent);
    this.problem.set({ text: `You’re now signed in as ${user.name}. ${about}`, unsure: sent });
    return true;
  }

  /** The dialog closes first, so that the page's result is what takes focus and is said. */
  #finish(message: string, deleted = false): void {
    if (this.#closed) return this.data.done(message, deleted);
    this.#ref.afterClosed().subscribe(() => this.data.done(message, deleted));
    this.#ref.close('done');
  }

  /**
   * Where the window can't hold the whole dialog (large text, small screen), what has to be read takes the focus, so
   * that it and the focus are both on screen (WCAG 2.4.7, 1.4.10). The buttons are next in the tab order.
   */
  #keepInView(selector: string): void {
    afterNextRender(
      () => {
        const host = this.#host.nativeElement;
        const surface = host.closest<HTMLElement>('.mat-mdc-dialog-surface');
        const target = host.querySelector<HTMLElement>(selector);
        if (!surface || !target || surface.scrollHeight <= surface.clientHeight) return;
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView?.({ block: 'start' });
      },
      { injector: this.#injector },
    );
  }

  #focusKeep(): void {
    if (this.#closed) return;
    afterNextRender(() => this.#host.nativeElement.querySelector<HTMLElement>('button.keep')?.focus(), {
      injector: this.#injector,
    });
  }
}

function asked(item: StaffClass): Asked {
  return { title: item.title, startAt: item.startAt, booked: item.confirmedCount, waiting: item.waitingCount };
}

/** AC-31.1: "8 booked and 2 waiting people will be emailed." */
function whoIsEmailed(booked: number, waiting: number): string {
  if (booked && waiting) return `${booked} booked and ${waiting} waiting people will be emailed.`;
  if (booked) return `${booked} booked ${booked === 1 ? 'person' : 'people'} will be emailed.`;
  if (waiting) return `${waiting} waiting ${waiting === 1 ? 'person' : 'people'} will be emailed.`;
  return 'Nobody is booked or waiting, so nobody will be emailed.';
}

/** D7: what those people lose, in the number they are; nothing of it where nobody is booked or waiting. */
function whatIsLost(booked: number, waiting: number): string {
  const seats = booked === 1 ? 'seat' : 'seats';
  const places = waiting === 1 ? 'place' : 'places';
  const lost = [booked ? seats : '', waiting ? `waitlist ${places}` : ''].filter(Boolean).join(' and ');
  return `${lost ? `They lose their ${lost}. ` : ''}This can’t be undone.`;
}

/** D2: true whether or not the unanswered request has cancelled the class. */
function ifNotCancelled(title: string, booked: number, waiting: number): string {
  const lead = `If ${title} wasn’t cancelled, trying again cancels it`;
  if (booked && waiting) return `${lead} and emails ${booked} booked and ${waiting} waiting people.`;
  if (booked) return `${lead} and emails ${booked} booked ${booked === 1 ? 'person' : 'people'}.`;
  if (waiting) return `${lead} and emails ${waiting} waiting ${waiting === 1 ? 'person' : 'people'}.`;
  return `${lead}. Nobody is booked or waiting, so nobody is emailed.`;
}

/** D8: the numbers before, where they are what changed; the class may also have been moved or renamed. */
function whatChanged(before: Asked | null, now: Asked): string {
  if (before && (before.booked !== now.booked || before.waiting !== now.waiting)) {
    return `The numbers changed. Before: ${before.booked} booked, ${before.waiting} waiting.`;
  }
  return 'This has changed since you were asked. Check it and answer again.';
}

/** Zero although people were there: a colleague cancelled it a moment before, and nothing is claimed. */
function emailedWords(emailed: number, expected: number): string {
  if (emailed === 0) return expected === 0 ? ' Nobody was booked or waiting.' : '';
  return emailed === 1 ? ' 1 person was emailed.' : ` ${emailed} people were emailed.`;
}
