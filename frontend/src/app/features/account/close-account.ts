import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { injectLeaveClosedAccount } from '../../core/auth/leave-closed-account';
import { StudioStore } from '../../core/studio/studio-store';
import { ConfirmDialog, type ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { AppIcon } from '../../shared/ui/icon/app-icon';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate } from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { textLength } from '../../shared/util/text-length';
import { tryAgainIn } from '../../shared/util/wait-minutes';
import type { Ahead, CloseResult, MyAccount } from './my-account-store';

export const CLOSE_MESSAGES = {
  password: 'Enter your password',
  tooLong: 'Password must be 128 characters or fewer',
  wrong: 'Your password is incorrect. Your account is still open.',
  busy: 'The system is busy, so your account is still open. Try again in a moment.',
  failed: 'We couldn’t close your account, so it is still open. Try again in a moment.',
  changed: 'Your bookings have changed. Read the list above, then press Close my account again.',
} as const;

export function bookingsLine(ahead: Ahead | null): string {
  switch (ahead?.bookings) {
    case undefined:
      return 'Your bookings for classes that haven’t started are cancelled, even inside 24 hours.';
    case 0:
      return 'You have no bookings for classes that haven’t started.';
    case 1:
      return 'Your booking for a class that hasn’t started is cancelled, even inside 24 hours.';
    default:
      return `Your ${ahead?.bookings} bookings for classes that haven’t started are cancelled, even inside 24 hours.`;
  }
}

export function placesLine(ahead: Ahead | null): string {
  switch (ahead?.places) {
    case undefined:
      return 'You are taken off every waitlist.';
    case 0:
      return 'You are on no waitlist.';
    case 1:
      return 'You are taken off the waitlist you’re on.';
    default:
      return `You are taken off the ${ahead?.places} waitlists you’re on.`;
  }
}

/** "Close your account" (US-37): what happens, the password, one question, and then what is known of the answer. */
@Component({
  selector: 'app-close-account',
  imports: [
    FormField,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    AppIcon,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    Outcome,
  ],
  templateUrl: './close-account.html',
  styleUrls: ['./account-section.scss', './close-account.scss'],
})
export class CloseAccount {
  readonly account = input.required<MyAccount>();

  protected readonly studio = inject(StudioStore);
  readonly #dialog = inject(MatDialog);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #submit = injectFormSubmit();
  readonly #leave = injectLeaveClosedAccount();
  #question: MatDialogRef<ConfirmDialog, boolean> | null = null;
  #left = false;

  protected readonly telHref = telHref;
  protected readonly messages = CLOSE_MESSAGES;
  protected readonly ahead = computed(() => this.account().view().ahead);
  protected readonly bookings = computed(() => bookingsLine(this.ahead()));
  protected readonly places = computed(() => placesLine(this.ahead()));

  protected readonly model = signal({ password: '' });
  protected readonly closeForm = form(this.model, (path) => {
    validate(path.password, ({ value }) => {
      if (!value()) return { kind: 'required', message: CLOSE_MESSAGES.password };
      return textLength(value()) > 128 ? { kind: 'max-length', message: CLOSE_MESSAGES.tooLong } : null;
    });
  });
  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matcher = this.errors.matcher(this.closeForm.password);
  protected readonly hidePassword = signal(true);
  /** The bookings are being read again, before the question. */
  protected readonly checking = signal(false);
  protected readonly busy = computed(() => this.checking() || this.closeForm().submitting());
  protected readonly changed = signal(false);
  protected readonly result = signal<CloseResult | null>(null);
  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    const message = this.#problem(this.result());
    if (message) return [{ message }];
    if (!this.submitAttempted()) return [];
    return this.errors.summary([['close-password', this.closeForm.password]], this.closeForm().errors());
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly outcome = viewChild(Outcome);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      // Another account's by now, or the page is left: the question names the person before.
      this.#question?.close(false);
    });
  }

  protected async ask(event: Event): Promise<void> {
    event.preventDefault();
    const profile = this.account().view().loaded?.profile;
    if (!profile || this.busy() || this.#question) return;
    this.submitAttempted.set(true);
    this.result.set(null);
    this.changed.set(false);
    this.account().settle();
    if (this.closeForm().invalid()) {
      this.#afterRender(() => this.summary()?.focus());
      return;
    }
    // What is decided on is what is true now: read again, and shown first if it differs.
    const shown = this.ahead();
    this.checking.set(true);
    const now = await this.account().recount();
    if (this.#left || !now) return;
    this.checking.set(false);
    if (shown && now.ahead && (shown.bookings !== now.ahead.bookings || shown.places !== now.ahead.places)) {
      this.changed.set(true);
      this.#afterRender(() => this.#host.nativeElement.querySelector<HTMLElement>('.changed')?.focus());
      return;
    }
    const ref = this.#dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: `Close ${profile.name}’s account?`,
        message:
          'Your name, email address and phone number are erased, your bookings for classes still to come are cancelled and you leave their waitlists. This can’t be undone.',
        confirmLabel: 'Close account',
        cancelLabel: 'Keep my account',
        destructive: true,
        safeFirst: true,
      },
      panelClass: 'public-dialog',
      width: '28rem',
      maxWidth: 'calc(100vw - 32px)',
    });
    this.#question = ref;
    ref.afterClosed().subscribe((confirmed) => {
      this.#question = null;
      if (confirmed && !this.#left) void this.#send(profile.id);
    });
  }

  async #send(userId: string): Promise<void> {
    let result: CloseResult | undefined;
    const accepted = await this.#submit(this.model, this.closeForm, 'Closing your account…', async (fields) => {
      result = await this.account().close(this.model().password, userId);
      return result.kind === 'wrong-password'
        ? { kind: 'wrong-password', message: CLOSE_MESSAGES.wrong, fieldTree: fields.password }
        : undefined;
    });
    // Also where the person has gone elsewhere meanwhile: the account is closed, or may be.
    if (result?.kind === 'closed') return this.#leave('closed');
    if (result?.kind === 'maybe') return this.#leave('unsure');
    if (this.#left || !result || result.kind === 'gone') return;
    if (accepted) this.result.set(result);
    this.#afterRender(() => (result?.kind === 'unsure' ? this.outcome() : this.summary())?.focus());
  }

  #problem(result: CloseResult | null): string | null {
    switch (result?.kind) {
      case 'busy':
        return CLOSE_MESSAGES.busy;
      case 'failed': {
        const phone = this.studio.details()?.phone;
        return phone ? `${CLOSE_MESSAGES.failed} Or call ${phone}.` : CLOSE_MESSAGES.failed;
      }
      case 'too-many': {
        const at = result.retryAt;
        const when =
          at && !Number.isNaN(Date.parse(at))
            ? `Try again after ${formatStudioDate(at, 'time')}.`
            : tryAgainIn(result.retryAfter);
        return `Too many tries. Your account is still open. ${when}`;
      }
      default:
        return null;
    }
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}
