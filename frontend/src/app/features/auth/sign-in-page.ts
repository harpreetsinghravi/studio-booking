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
import { FormField, email, form, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { safeReturnUrl } from '../../core/auth/guards';
import { ApiError } from '../../core/http/api-error';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate } from '../../shared/util/studio-date';

/** Wording of the problem types the form shows itself (AC-02.2, AC-02.3, SCR-04). */
export const SIGN_IN_MESSAGES = {
  credentials: 'Email or password is incorrect',
  rateLimited: 'Too many attempts from your connection. Try again in a few minutes.',
  stillChecking: 'We’re still checking another sign-in for this address. Try again in a moment.',
  unavailable: 'We couldn’t sign you in right now. Try again in a moment.',
} as const;

/** A `Retry-After` up to this long is "a moment". */
const SHORT_WAIT_SECONDS = 5;

/** SCR-04 sign in (staff in 0a; customers join in 2a). */
@Component({
  selector: 'app-sign-in-page',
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
  ],
  templateUrl: './sign-in-page.html',
  styleUrls: ['./auth-card.scss', './sign-in-page.scss'],
})
export class SignInPage {
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  readonly #studio = inject(StudioStore);
  readonly #submit = injectFormSubmit();

  /** Same-site path to return to after signing in (`?return=`, withComponentInputBinding). */
  readonly return = input<string>();

  protected readonly studioName = this.#studio.name;
  protected readonly model = signal({ email: '', password: '' });
  protected readonly signInForm = form(this.model, (path) => {
    required(path.email, { message: 'Enter your email address' });
    email(path.email, { message: 'Enter an email address in the correct format, like name@example.com' });
    required(path.password, { message: 'Enter your password' });
  });

  protected readonly submitAttempted = signal(false);
  protected readonly hidePassword = signal(true);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly emailMatcher = this.errors.matcher(this.signInForm.email);
  protected readonly passwordMatcher = this.errors.matcher(this.signInForm.password);
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary(
          [
            ['sign-in-email', this.signInForm.email],
            ['sign-in-password', this.signInForm.password],
          ],
          this.signInForm().errors(),
        )
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);

  /** The lock is per address (AC-02.3): it ends at `until`, and editing the email to another address lifts it. */
  readonly #lock = signal<{ email: string; until: number } | null>(null);
  readonly #now = signal(Date.now());
  protected readonly locked = computed(() => {
    const lock = this.#lock();
    return lock !== null && this.#now() < lock.until && lock.email === normalise(this.model().email);
  });
  protected readonly notice = computed(() => (this.return() ? 'Sign in to continue.' : null));

  #unlockTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.#unlockTimer));
  }

  /** One timer re-enables the button when the lock ends. No countdown is shown (it would be announced). */
  #scheduleUnlock(until: number): void {
    clearTimeout(this.#unlockTimer);
    this.#unlockTimer = setTimeout(() => this.#now.set(Date.now()), Math.max(0, until - Date.now()) + 250);
  }

  protected async signIn(event: Event): Promise<void> {
    event.preventDefault();
    if (this.locked() || this.signInForm().submitting()) return;
    this.submitAttempted.set(true);
    const succeeded = await this.#submit(this.model, this.signInForm, 'Signing in…', async (fields) => {
      try {
        await this.#auth.signIn(fields().value());
        return undefined;
      } catch (error) {
        return this.refusal(error, fields().value().email);
      }
    });
    if (succeeded) {
      await this.#router.navigateByUrl(safeReturnUrl(this.return(), this.#auth.homeUrl()));
    } else {
      document.title = `Error: Sign in | ${this.studioName()}`;
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }

  private refusal(error: unknown, address: string): { kind: string; message: string } {
    if (error instanceof ApiError) {
      if (error.status === 401) return { kind: 'credentials', message: SIGN_IN_MESSAGES.credentials };
      if (error.status === 423) {
        const retryAt = error.problem?.retryAt;
        const until = retryAt ? Date.parse(retryAt) : Number.NaN;
        if (Number.isNaN(until)) {
          return { kind: 'locked', message: 'Too many failed attempts. Try again in 15 minutes.' };
        }
        this.#lock.set({ email: normalise(address), until });
        this.#now.set(Date.now());
        this.#scheduleUnlock(until);
        return {
          kind: 'locked',
          message: `Too many failed attempts. Try again after ${formatStudioDate(retryAt, 'time')}.`,
        };
      }
      if (error.status === 429) {
        // A wait of seconds means parallel sign-ins for this address are being checked, not a rate limit.
        const brief = error.retryAfter !== undefined && error.retryAfter <= SHORT_WAIT_SECONDS;
        return { kind: 'rate-limited', message: SIGN_IN_MESSAGES[brief ? 'stillChecking' : 'rateLimited'] };
      }
    }
    return { kind: 'unavailable', message: SIGN_IN_MESSAGES.unavailable };
  }
}

function normalise(address: string): string {
  return address.trim().toLowerCase();
}
