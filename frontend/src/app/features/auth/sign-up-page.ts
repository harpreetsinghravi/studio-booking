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
import { FormField, type ValidationError, form, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import type { SignUpRequest } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { safeReturnUrl } from '../../core/auth/guards';
import { ReturnClass } from '../../core/auth/return-class';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { EmailInput } from '../../shared/ui/email-input/email-input';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { EMAIL_FORMAT, emailAddress } from '../../shared/util/email-rules';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { textLength } from '../../shared/util/text-length';
import { tryAgainIn } from '../../shared/util/wait-minutes';
import { ReturnClassStore } from './return-class-store';
import { type SignUpRefusal, SignUpStore } from './sign-up-store';

const PHONE = /^[0-9 +()-]{7,20}$/;

export const SIGN_UP_MESSAGES = {
  name: 'Enter your name',
  nameLength: 'Use 100 characters or fewer',
  phone: 'Enter a phone number, for example 555-0142',
  adult: 'You must be 18 or older to book classes',
  inUse: 'An account with this email already exists.',
  notCreated: 'We couldn’t create your account. Nothing was saved. Try again in a moment.',
  unknown:
    'We couldn’t confirm whether your account was created. Check your email for a link from us. If none arrives, try again.',
} as const;

/** What "Send it again" says afterwards. Never "sent": over the hourly limit the answer is the same (AC-15.6). */
export const RESEND_MESSAGES = {
  done: 'We’ve got your request. If a new email arrives, use that one: older links stop working. If nothing arrives in a few minutes, try again in an hour.',
  failed: 'We couldn’t send it again. Try again in a moment.',
  unknown: 'We couldn’t confirm whether another email was sent. Check your inbox and spam folder.',
} as const;

/**
 * SCR-03 sign up (US-15). No password here: it is chosen through the emailed link (CR-2), and nothing is signed in
 * (OI-5).
 */
@Component({
  selector: 'app-sign-up-page',
  imports: [
    FormField,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    EmailInput,
  ],
  providers: [SignUpStore, ReturnClassStore],
  templateUrl: './sign-up-page.html',
  styleUrls: ['./auth-card.scss', './sign-up-page.scss'],
})
export class SignUpPage {
  readonly #store = inject(SignUpStore);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #studio = inject(StudioStore);
  readonly #title = inject(Title);
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #returnClass = inject(ReturnClass);
  readonly #submit = injectFormSubmit();

  /** The page to come back to after signing in (`?return=`). */
  readonly return = input<string>();
  readonly #returnPath = computed(() => safeReturnUrl(this.return(), '') || undefined);
  protected readonly returnClass = inject(ReturnClassStore).read(this.#returnPath);
  protected readonly returnQuery = computed((): Record<string, string> => {
    const path = this.#returnPath();
    return path ? { return: path } : {};
  });

  /** The sign-up the server accepted: the page then says to check the inbox. */
  protected readonly accepted = signal<SignUpRequest | null>(null);
  protected readonly sending = signal(false);
  /** What "Send it again" came to; `taken` offers the two ways into an account that exists by now. */
  protected readonly resent = signal<ResendResult | null>(null);

  protected readonly model = signal({ name: '', email: '', phone: '', adult: false });
  protected readonly signUpForm = form(this.model, (path) => {
    validate(path.name, ({ value }) => {
      const name = value().trim();
      if (!name) return { kind: 'required', message: SIGN_UP_MESSAGES.name };
      return textLength(name) > 100 ? { kind: 'max-length', message: SIGN_UP_MESSAGES.nameLength } : null;
    });
    emailAddress(path.email, 'store', EMAIL_FORMAT);
    validate(path.phone, ({ value }) => {
      const phone = value().trim();
      return phone && !PHONE.test(phone) ? { kind: 'pattern', message: SIGN_UP_MESSAGES.phone } : null;
    });
    validate(path.adult, ({ value }) => (value() ? null : { kind: 'required', message: SIGN_UP_MESSAGES.adult }));
  });

  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matchers = {
    name: this.errors.matcher(this.signUpForm.name),
    email: this.errors.matcher(this.signUpForm.email),
    phone: this.errors.matcher(this.signUpForm.phone),
  };
  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    if (!this.submitAttempted()) return [];
    const fields = this.signUpForm;
    const items = this.errors.summary(
      [
        ['sign-up-name', fields.name],
        ['sign-up-email', fields.email],
        ['sign-up-phone', fields.phone],
        ['sign-up-adult', fields.adult],
      ],
      fields().errors(),
    );
    const taken = fields
      .email()
      .errors()
      .find((error) => error.kind === 'email-in-use');
    if (!taken) return items;
    const query = this.returnQuery();
    return items.map((item) =>
      item.message === taken.message
        ? {
            ...item,
            link: { route: '/sign-in', query, text: 'Sign in', after: ' or ' },
            more: { route: '/forgot-password', text: 'reset your password', after: '.' },
          }
        : item,
    );
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');

  /** The field shows the whole sentence; in the summary its two ways on are links. */
  protected emailError(): string | null {
    const message = this.errors.inline(this.signUpForm.email);
    const taken = this.signUpForm
      .email()
      .errors()
      .some((error) => error.kind === 'email-in-use');
    return message && taken ? `${message} Sign in or reset your password.` : message;
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.signUpForm().submitting()) return;
    this.submitAttempted.set(true);
    let request: SignUpRequest | undefined;
    const created = await this.#submit(this.model, this.signUpForm, 'Creating account…', async (fields) => {
      const value = fields().value();
      request = {
        name: value.name.trim(),
        email: value.email.trim(),
        phone: value.phone.trim() || null,
        adultConfirmed: value.adult,
      };
      const refusal = await this.#store.create(request);
      if (refusal === null) return undefined;
      switch (refusal.kind) {
        case 'email-in-use':
          return { kind: 'email-in-use', message: SIGN_UP_MESSAGES.inUse, fieldTree: fields.email };
        case 'signed-in':
          await this.#auth.refresh();
          return { kind: 'signed-in', message: SIGN_UP_MESSAGES.notCreated };
        case 'rate-limited':
          return { kind: 'server', message: tooMany(refusal.retryAfter) };
        case 'unknown':
          return { kind: 'server', message: SIGN_UP_MESSAGES.unknown };
        case 'failed':
          return { kind: 'server', message: SIGN_UP_MESSAGES.notCreated };
        case 'fields': {
          const targets = {
            name: fields.name,
            email: fields.email,
            phone: fields.phone,
            adultConfirmed: fields.adult,
          };
          const wording: Record<string, string> = {
            email: EMAIL_FORMAT,
            'adult-required': SIGN_UP_MESSAGES.adult,
          };
          return refusal.fieldErrors.map((error): ValidationError.WithOptionalFieldTree => ({
            kind: error.code,
            message: wording[error.code] ?? error.message,
            fieldTree: targets[error.field as keyof typeof targets] ?? fields,
          }));
        }
      }
    });
    // Remembered for the emailed link's page, whether or not this one is still here.
    if (created) this.#rememberClass();
    // The person went to another page while waiting: its title and focus are no longer this page's to change.
    if (this.#destroyRef.destroyed) return;
    if (!created && (await this.#leftAsSignedIn())) return;
    if (created) {
      this.accepted.set(request ?? null);
      this.#title.setTitle(`Check your email | ${this.#studio.name()}`);
      this.#afterRender(() => this.heading().nativeElement.focus());
    } else {
      this.#title.setTitle(`Error: Create an account | ${this.#studio.name()}`);
      this.#afterRender(() => this.summary()?.focus());
    }
  }

  /** The same sign-up again: the server replaces the unfinished one and sends a new link (AC-15.6). */
  protected async sendAgain(): Promise<void> {
    const request = this.accepted();
    if (!request || this.sending()) return;
    this.sending.set(true);
    // Cleared first, so that the same words are announced a second time.
    this.resent.set(null);
    const refusal = await this.#store.create(request);
    if (refusal === null) this.#rememberClass();
    if (refusal?.kind === 'signed-in') await this.#auth.refresh();
    // Left, or gone back to the form meanwhile: the answer is about a page that is no longer there.
    if (this.#destroyRef.destroyed || this.accepted() !== request) return;
    this.sending.set(false);
    if (refusal?.kind === 'signed-in' && (await this.#leftAsSignedIn())) return;
    const result = resendResult(refusal);
    this.resent.set(result);
    if (result.taken) {
      // No email is coming, so the heading changes too (P2). It takes the focus of the button, which is gone (N7).
      this.#title.setTitle(`You already have an account | ${this.#studio.name()}`);
      this.#afterRender(() => this.heading().nativeElement.focus());
    }
  }

  /** "Wrong address?": the form again, with what was typed still in it. */
  protected correct(): void {
    this.accepted.set(null);
    this.sending.set(false);
    this.resent.set(null);
    this.submitAttempted.set(false);
    this.#title.setTitle(`Create an account | ${this.#studio.name()}`);
    this.#afterRender(() => this.emailInput()?.nativeElement.focus());
  }

  async #leftAsSignedIn(): Promise<boolean> {
    const signedIn = this.#auth.user();
    if (!signedIn) return false;
    this.#notifier.info(`You’re already signed in as ${signedIn.name}.`);
    await this.#router.navigateByUrl(this.#auth.homeUrl());
    return true;
  }

  #rememberClass(): void {
    const from = this.returnClass();
    if (from) this.#returnClass.remember(from);
  }

  #afterRender(action: () => void): void {
    afterNextRender(action, { injector: this.#injector });
  }
}

function tooMany(retryAfter: number | undefined): string {
  return `Too many attempts. ${tryAgainIn(retryAfter)}`;
}

interface ResendResult {
  readonly text: string;
  readonly taken?: boolean;
  readonly failed?: boolean;
}

function resendResult(refusal: SignUpRefusal | null): ResendResult {
  switch (refusal?.kind) {
    case undefined:
      return { text: RESEND_MESSAGES.done };
    case 'email-in-use':
      return { text: SIGN_UP_MESSAGES.inUse, taken: true };
    case 'rate-limited':
      return { text: tooMany(refusal.retryAfter), failed: true };
    case 'unknown':
      return { text: RESEND_MESSAGES.unknown, failed: true };
    default:
      return { text: RESEND_MESSAGES.failed, failed: true };
  }
}
