import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form, required, validate } from '@angular/forms/signals';
import type { ErrorStateMatcher } from '@angular/material/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { AppIcon } from '../../shared/ui/icon/app-icon';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { textLength } from '../../shared/util/text-length';
import type { PasswordResult } from './password-change';
import { tryAgain } from './wait';

const MIN = 15;
const MAX = 64;

export const PASSWORD_MESSAGES = {
  current: 'Enter your current password',
  currentTooLong: 'Password must be 128 characters or fewer',
  next: 'Enter a new password',
  short: `Use at least ${MIN} characters`,
  long: `Use ${MAX} characters or fewer`,
  confirm: 'Enter the password again',
  mismatch: 'The passwords don’t match',
  wrong: 'Your current password is incorrect',
  wrongAfterLost:
    'Your current password is incorrect. Your earlier change may have gone through: if so, your current password is now the new one you chose then.',
  common: 'That password is too common. Try a few unrelated words.',
  busy: 'The system is busy, so your password hasn’t been changed. Try again in a moment.',
  failed: 'We couldn’t change your password. It hasn’t been changed. Try again.',
  done: 'Password changed. Your other sessions were signed out.',
  emailCancelled: 'Your email change was cancelled. Ask for it again if you still want it.',
  emailMaybeCancelled: 'If an email change was waiting to be confirmed, it has been cancelled.',
  forgot: 'Forgot your password?',
} as const;

const EMPTY = { current: '', next: '', confirm: '' };
/** The way on without the current password (SCR-06). `from` brings the person back here. */
const FORGOT = { route: '/forgot-password', query: { from: 'account' }, text: PASSWORD_MESSAGES.forgot } as const;
const TARGETS: Readonly<Record<string, string>> = {
  currentPassword: 'current-password',
  newPassword: 'new-password',
};

/**
 * Change the password (US-35), for customers (SCR-09) and staff (SCR-16). The three fields are emptied after every
 * answer; what the server said about one of them stands under it until something is typed or sent again.
 */
@Component({
  selector: 'app-password-section',
  imports: [
    FormField,
    RouterLink,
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
  templateUrl: './password-section.html',
  styleUrl: './account-section.scss',
})
export class PasswordSection {
  readonly heading = input.required<string>();
  /** The address signed in with: password managers save the new password under it. */
  readonly email = input.required<string>();
  readonly change = input.required<(currentPassword: string, newPassword: string) => Promise<PasswordResult>>();
  /** A new press: what the page said above has been read. */
  readonly pressed = input<() => void>(() => undefined);
  readonly phone = input<string>();
  /** A customer's waiting change of address goes with the old password (FR-25). Staff have none. */
  readonly cancelsEmailChange = input(false);

  readonly #injector = inject(Injector);
  readonly #submit = injectFormSubmit();
  #left = false;

  protected readonly forgot = FORGOT;
  protected readonly min = MIN;
  protected readonly max = MAX;
  protected readonly model = signal(EMPTY);
  protected readonly passwordForm = form(this.model, (path) => {
    required(path.current, { message: PASSWORD_MESSAGES.current });
    validate(path.current, ({ value }) =>
      textLength(value()) > 128 ? { kind: 'max-length', message: PASSWORD_MESSAGES.currentTooLong } : null,
    );
    required(path.next, { message: PASSWORD_MESSAGES.next });
    validate(path.next, ({ value }) => {
      if (value() && textLength(value()) < MIN) return { kind: 'min-length', message: PASSWORD_MESSAGES.short };
      return textLength(value()) > MAX ? { kind: 'max-length', message: PASSWORD_MESSAGES.long } : null;
    });
    required(path.confirm, { message: PASSWORD_MESSAGES.confirm });
    validate(path.confirm, ({ value, valueOf }) =>
      value() && value() !== valueOf(path.next) ? { kind: 'mismatch', message: PASSWORD_MESSAGES.mismatch } : null,
    );
  });
  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly hidden = signal(true);
  /** What the last change sent came to; gone at the next press. */
  protected readonly result = signal<PasswordResult | null>(null);

  /** What the server said about a field, while that field is still empty. */
  protected readonly refused = computed((): { current?: string; next?: string } => {
    const result = this.result();
    const { current, next } = this.model();
    if (result?.kind === 'wrong-password') return current ? {} : { current: PASSWORD_MESSAGES.wrong };
    if (result?.kind !== 'fields') return {};
    const of = (field: string) => result.errors.find((error) => error.field === field);
    const said = (field: string) => {
      const error = of(field);
      if (!error) return undefined;
      return error.code === 'common-password' ? PASSWORD_MESSAGES.common : error.message;
    };
    return { current: current ? undefined : said('currentPassword'), next: next ? undefined : said('newPassword') };
  });
  protected readonly matchers = {
    current: this.#matcher('current'),
    next: this.#matcher('next'),
    confirm: this.errors.matcher(this.passwordForm.confirm),
  };

  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    const result = this.result();
    switch (result?.kind) {
      case 'wrong-password':
        return [
          {
            targetId: 'current-password',
            message: result.earlier ? PASSWORD_MESSAGES.wrongAfterLost : `${PASSWORD_MESSAGES.wrong}.`,
            link: FORGOT,
          },
        ];
      case 'fields':
        return result.errors.map((error) => ({
          targetId: TARGETS[error.field],
          message: error.code === 'common-password' ? PASSWORD_MESSAGES.common : error.message,
        }));
      case 'busy':
        return [{ message: PASSWORD_MESSAGES.busy }];
      case 'failed': {
        const phone = this.phone();
        return [{ message: phone ? `${PASSWORD_MESSAGES.failed} Or call ${phone}.` : PASSWORD_MESSAGES.failed }];
      }
      case 'too-many': {
        const state = result.earlier
          ? 'We’re not sure your password was changed. There have been too many tries.'
          : 'Too many tries. Your password hasn’t been changed.';
        return [{ message: `${state} ${tryAgain(result)}`, link: FORGOT }];
      }
    }
    if (result || !this.submitAttempted()) return [];
    return this.errors.summary(
      [
        ['current-password', this.passwordForm.current],
        ['new-password', this.passwordForm.next],
        ['confirm-password', this.passwordForm.confirm],
      ],
      this.passwordForm().errors(),
    );
  });
  protected readonly status = computed(() => {
    const result = this.result();
    if (result?.kind !== 'changed') return '';
    const also = { yes: PASSWORD_MESSAGES.emailCancelled, maybe: PASSWORD_MESSAGES.emailMaybeCancelled, no: '' };
    return `${PASSWORD_MESSAGES.done} ${also[result.emailCancelled]}`.trim();
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly outcome = viewChild(Outcome);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
  }

  protected edited(): void {
    // What was said about a finished change goes when the next one is typed; a doubt stays until the next press.
    if (this.result()?.kind === 'changed') this.result.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.passwordForm().submitting()) return;
    this.submitAttempted.set(true);
    this.result.set(null);
    this.pressed()();
    let result: PasswordResult | undefined;
    const accepted = await this.#submit(this.model, this.passwordForm, 'Changing your password…', async (fields) => {
      const { current, next } = fields().value();
      result = await this.change()(current, next);
      return undefined;
    });
    // Another person's by now: the page has already dropped this form.
    if (this.#left || result?.kind === 'gone') return;
    if (!accepted || !result) {
      this.#afterRender(() => this.summary()?.focus());
      return;
    }
    // No password stays in the page after an answer, whatever it was.
    this.submitAttempted.set(false);
    this.hidden.set(true);
    this.passwordForm().reset(EMPTY);
    this.result.set(result);
    if (result.kind === 'unsure') this.#afterRender(() => this.outcome()?.focus());
    else if (result.kind !== 'changed') this.#afterRender(() => this.summary()?.focus());
  }

  #matcher(name: 'current' | 'next'): ErrorStateMatcher {
    return {
      isErrorState: () => !!this.refused()[name] || this.errors.message(this.passwordForm[name]) !== null,
    };
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}
