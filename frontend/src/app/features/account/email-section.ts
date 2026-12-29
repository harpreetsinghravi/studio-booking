import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, type ValidationError, form, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { EmailInput } from '../../shared/ui/email-input/email-input';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { AppIcon } from '../../shared/ui/icon/app-icon';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { emailAddress } from '../../shared/util/email-rules';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import type { EmailResult, MyAccount } from './my-account-store';
import { tryAgain } from './wait';

export const EMAIL_MESSAGES = {
  required: 'Enter your new email address',
  same: 'That’s the address you sign in with now',
  inUse: 'This email address is already in use',
  busy: 'The system is busy, so no link was sent. Try again in a moment.',
  failed: 'We couldn’t send the link. Nothing was changed. Try again in a moment.',
} as const;

/** "Email": a new address, which takes over only when the link sent to it is used (US-34). */
@Component({
  selector: 'app-email-section',
  imports: [
    FormField,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    AppIcon,
    MatProgressBarModule,
    EmailInput,
    EmailText,
    ErrorSummary,
    Field,
    Outcome,
  ],
  templateUrl: './email-section.html',
  styleUrl: './account-section.scss',
})
export class EmailSection {
  readonly account = input.required<MyAccount>();

  readonly #injector = inject(Injector);
  readonly #submit = injectFormSubmit();
  #left = false;
  #discarded = false;

  protected readonly profile = computed(() => this.account().view().loaded?.profile);
  protected readonly model = signal({ newEmail: '' });
  protected readonly emailForm = form(this.model, (path) => {
    emailAddress(path.newEmail, 'store', EMAIL_MESSAGES.required);
    validate(path.newEmail, ({ value }) =>
      value().trim().toLowerCase() === this.profile()?.email.toLowerCase()
        ? { kind: 'same', message: EMAIL_MESSAGES.same }
        : null,
    );
  });
  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matcher = this.errors.matcher(this.emailForm.newEmail);
  /**
   * What the last press came to. Gone once the password is changed, or may be: the link it speaks of may be dead
   * (FR-25).
   */
  protected readonly result = linkedSignal<number, EmailResult | null>({
    source: () => this.account().linksInDoubt(),
    computation: () => null,
  });
  /** The password changed, or may have, while this was on its way. */
  readonly #overtaken = signal(false);
  /**
   * The result as far as it is said. One overtaken by a password change holds only while the record shows the address
   * waiting, whenever that is read.
   */
  protected readonly said = computed(() => {
    const result = this.result();
    if (!this.#overtaken() || (result?.kind !== 'sent' && result?.kind !== 'unsure')) return result;
    return this.profile()?.pendingEmail?.toLowerCase() === result.to.trim().toLowerCase() ? result : null;
  });
  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    const result = this.result();
    switch (result?.kind) {
      case 'busy':
        return [{ message: EMAIL_MESSAGES.busy }];
      case 'failed':
        return [{ message: EMAIL_MESSAGES.failed }];
      case 'too-many':
        return [{ message: `Too many requests, so no link was sent this time. ${tryAgain(result)}` }];
    }
    if (!this.submitAttempted()) return [];
    return this.errors.summary([['account-new-email', this.emailForm.newEmail]], this.emailForm().errors());
  });
  /** The same words over the hourly limit, where nothing goes out (AC-34.1, NFR-12). */
  protected readonly status = computed(() => {
    const result = this.said();
    // Gone once the address is another than the one the sentence names: confirmed in another tab, or elsewhere.
    if (result?.kind !== 'sent' || result.current !== this.profile()?.email) return '';
    const checked = result.checked ? 'No answer came back at first, so we checked. ' : '';
    return `${checked}We’ve got your request. If an email arrives at ${result.to}, open its link to confirm. You’ll keep signing in with ${result.current} until then. If nothing arrives in a few minutes, check the address and your spam folder, or try again in an hour.`;
  });
  protected readonly again = computed(() => {
    const result = this.result();
    return result?.kind === 'unsure' && result.wait
      ? `There have been too many tries. ${tryAgain(result.wait)}`
      : 'If nothing arrives in a few minutes, send it again.';
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly outcome = viewChild(Outcome);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
  }

  /** What would be lost by leaving. */
  unsavedChanges(): string | null {
    return !this.#discarded && this.model().newEmail.trim() ? 'the new email address you typed' : null;
  }

  discard(): void {
    this.#discarded = true;
  }

  protected edited(): void {
    if (this.result()?.kind === 'sent') this.result.set(null);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.emailForm().submitting()) return;
    this.submitAttempted.set(true);
    this.result.set(null);
    this.account().settle();
    let result: EmailResult | undefined;
    let sent = '';
    const passwordsBefore = this.account().linksInDoubt();
    const accepted = await this.#submit(this.model, this.emailForm, 'Sending the link…', async (fields) => {
      sent = fields().value().newEmail;
      result = await this.account().requestEmail(sent.trim());
      const refusal = (kind: string, message: string): ValidationError.WithOptionalFieldTree => ({
        kind,
        message,
        fieldTree: fields.newEmail,
      });
      if (result.kind === 'in-use') {
        return [refusal('email-in-use', result.own ? EMAIL_MESSAGES.same : EMAIL_MESSAGES.inUse)];
      }
      if (result.kind === 'fields') return result.errors.map((error) => refusal(error.code, error.message));
      return undefined;
    });
    if (this.#left || result?.kind === 'gone') return;
    if (!accepted || !result) {
      this.#afterRender(() => this.summary()?.focus());
      return;
    }
    this.#overtaken.set(this.account().linksInDoubt() !== passwordsBefore);
    this.result.set(result);
    if (result.kind === 'sent') {
      this.submitAttempted.set(false);
      // What was typed since it was sent stays.
      if (this.model().newEmail === sent) this.emailForm().reset({ newEmail: '' });
    } else if (result.kind === 'unsure') {
      this.submitAttempted.set(false);
      this.#afterRender(() => this.outcome()?.focus());
    } else {
      this.#afterRender(() => this.summary()?.focus());
    }
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}
