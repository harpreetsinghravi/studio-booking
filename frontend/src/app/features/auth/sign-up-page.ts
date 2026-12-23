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
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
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
import { ReturnClassStore } from './return-class-store';
import { NOT_CREATED, SignUpStore } from './sign-up-store';

const MIN = 15;
const MAX = 64;
const PHONE = /^[0-9 +()-]{7,20}$/;

export const SIGN_UP_MESSAGES = {
  name: 'Enter your name',
  nameLength: 'Use 100 characters or fewer',
  password: 'Enter a password',
  short: `Use at least ${MIN} characters`,
  long: `Use ${MAX} characters or fewer`,
  common: 'That password is too common. Try a few unrelated words.',
  phone: 'Enter a phone number, for example 555-0142',
  adult: 'You must be 18 or older to book classes',
  inUse: 'An account with this email already exists.',
  inUseAfterNoAnswer: 'Your earlier attempt may have created it: check your email.',
} as const;

/** SCR-03 sign up (US-15). It starts no session: the account is used after signing in (OI-5). */
@Component({
  selector: 'app-sign-up-page',
  imports: [
    FormField,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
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
  readonly #class = inject(ReturnClassStore).read(this.#returnPath);
  protected readonly returnQuery = computed((): Record<string, string> => {
    const path = this.#returnPath();
    return path ? { return: path } : {};
  });

  /** The address the link went to, once the account exists. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly model = signal({ name: '', email: '', password: '', phone: '', adult: false });
  protected readonly signUpForm = form(this.model, (path) => {
    validate(path.name, ({ value }) => {
      const name = value().trim();
      if (!name) return { kind: 'required', message: SIGN_UP_MESSAGES.name };
      return textLength(name) > 100 ? { kind: 'max-length', message: SIGN_UP_MESSAGES.nameLength } : null;
    });
    emailAddress(path.email, 'store', EMAIL_FORMAT);
    validate(path.password, ({ value }) => {
      const length = textLength(value());
      if (!length) return { kind: 'required', message: SIGN_UP_MESSAGES.password };
      if (length < MIN) return { kind: 'min-length', message: SIGN_UP_MESSAGES.short };
      return length > MAX ? { kind: 'max-length', message: SIGN_UP_MESSAGES.long } : null;
    });
    validate(path.phone, ({ value }) => {
      const phone = value().trim();
      return phone && !PHONE.test(phone) ? { kind: 'pattern', message: SIGN_UP_MESSAGES.phone } : null;
    });
    validate(path.adult, ({ value }) => (value() ? null : { kind: 'required', message: SIGN_UP_MESSAGES.adult }));
  });

  protected readonly submitAttempted = signal(false);
  protected readonly hidePassword = signal(true);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matchers = {
    name: this.errors.matcher(this.signUpForm.name),
    email: this.errors.matcher(this.signUpForm.email),
    password: this.errors.matcher(this.signUpForm.password),
    phone: this.errors.matcher(this.signUpForm.phone),
  };
  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    if (!this.submitAttempted()) return [];
    const fields = this.signUpForm;
    const items = this.errors.summary(
      [
        ['sign-up-name', fields.name],
        ['sign-up-email', fields.email],
        ['sign-up-password', fields.password],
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
    const address = this.model().email.trim();
    const created = await this.#submit(this.model, this.signUpForm, 'Creating account…', async (fields) => {
      const value = fields().value();
      const refusal = await this.#store.create({
        name: value.name.trim(),
        email: value.email.trim(),
        password: value.password,
        phone: value.phone.trim() || null,
        adultConfirmed: value.adult,
      });
      if (refusal === null) return undefined;
      switch (refusal.kind) {
        case 'email-in-use': {
          const message = refusal.maybeOwn
            ? `${SIGN_UP_MESSAGES.inUse} ${SIGN_UP_MESSAGES.inUseAfterNoAnswer}`
            : SIGN_UP_MESSAGES.inUse;
          return { kind: 'email-in-use', message, fieldTree: fields.email };
        }
        case 'signed-in':
          await this.#auth.refresh();
          return { kind: 'signed-in', message: NOT_CREATED };
        case 'failed':
          return { kind: 'server', message: refusal.message };
        case 'fields': {
          const targets = {
            name: fields.name,
            email: fields.email,
            password: fields.password,
            phone: fields.phone,
            adultConfirmed: fields.adult,
          };
          const wording: Record<string, string> = {
            'common-password': SIGN_UP_MESSAGES.common,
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
    const from = this.#class();
    if (created && from) this.#returnClass.remember(from);
    // The person went to another page while waiting: its title and focus are no longer this page's to change.
    if (this.#destroyRef.destroyed) return;
    const signedIn = this.#auth.user();
    if (!created && signedIn) {
      this.#notifier.info(`You’re already signed in as ${signedIn.name}.`);
      await this.#router.navigateByUrl(this.#auth.homeUrl());
      return;
    }
    if (created) {
      this.sentTo.set(address);
      this.#title.setTitle(`Check your email | ${this.#studio.name()}`);
      afterNextRender(() => this.heading().nativeElement.focus(), { injector: this.#injector });
    } else {
      this.#title.setTitle(`Error: Create an account | ${this.#studio.name()}`);
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }
}
