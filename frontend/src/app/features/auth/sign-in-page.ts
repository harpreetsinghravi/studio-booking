import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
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
import { FormField, form, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { SIGNED_OUT, SIGNED_OUT_MESSAGE } from '../../core/layout/sign-out';
import { safeReturnUrl } from '../../core/auth/guards';
import { ApiError } from '../../core/http/api-error';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { EmailInput } from '../../shared/ui/email-input/email-input';
import { Field } from '../../shared/ui/field/field';
import { emailAddress } from '../../shared/util/email-rules';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate } from '../../shared/util/studio-date';
import { ReturnClassStore } from './return-class-store';
import { AppIcon } from '../../shared/ui/icon/app-icon';

/** Wording of the problem types the form shows itself (AC-02.2, AC-02.3, SCR-04). */
export const SIGN_IN_MESSAGES = {
  credentials: 'Email or password is incorrect',
  rateLimited: 'Too many attempts from your connection. Try again in a few minutes.',
  stillChecking: 'We’re still checking another sign-in for this address. Try again in a moment.',
  unavailable: 'We couldn’t sign you in right now. Try again in a moment.',
} as const;

/** How the lock message ends: a password set through an emailed link ends the lock (SCR-04, AC-06.7). */
const RESET_INSTEAD = { route: '/forgot-password', text: 'reset your password', after: ' to sign in sooner.' } as const;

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
    AppIcon,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    EmailInput,
  ],
  providers: [ReturnClassStore],
  templateUrl: './sign-in-page.html',
  styleUrls: ['./auth-card.scss', './sign-in-page.scss'],
})
export class SignInPage {
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #studio = inject(StudioStore);
  readonly #submit = injectFormSubmit();

  /**
   * Set where this page was reached by signing out (AC-02.4). Read from the history entry: the shell changes from
   * the back office's to the public one, and its outlet makes this page after the navigation has ended. Taken out of
   * the entry once read: Back or a reload would say it again, maybe to somebody else.
   */
  protected readonly signedOut = takeSignedOut(inject(Location));

  constructor() {
    // Said by the announcer: a live region that arrives with its text is not read out.
    const announcer = inject(LiveAnnouncer);
    if (this.signedOut) afterNextRender(() => void announcer.announce(SIGNED_OUT_MESSAGE));
  }

  /** Same-site path to return to after signing in (`?return=`, withComponentInputBinding). */
  readonly return = input<string>();

  readonly #returnPath = computed(() => safeReturnUrl(this.return(), '') || undefined);
  readonly #class = inject(ReturnClassStore).read(this.#returnPath);
  protected readonly returnQuery = computed((): Record<string, string> => {
    const path = this.#returnPath();
    return path ? { return: path } : {};
  });
  protected readonly studioName = this.#studio.name;
  protected readonly model = signal({ email: '', password: '' });
  protected readonly signInForm = form(this.model, (path) => {
    emailAddress(path.email, 'lookup', 'Enter your email address');
    required(path.password, { message: 'Enter your password' });
  });

  protected readonly submitAttempted = signal(false);
  protected readonly hidePassword = signal(true);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly emailMatcher = this.errors.matcher(this.signInForm.email);
  protected readonly passwordMatcher = this.errors.matcher(this.signInForm.password);
  protected readonly summaryItems = computed<readonly ErrorSummaryItem[]>(() => {
    if (!this.submitAttempted()) return [];
    const formErrors = this.signInForm().errors();
    const items = this.errors.summary(
      [
        ['sign-in-email', this.signInForm.email],
        ['sign-in-password', this.signInForm.password],
      ],
      formErrors,
    );
    const locked = formErrors.find((error) => error.kind === 'locked');
    return locked
      ? items.map((item) => (item.message === locked.message ? { ...item, link: RESET_INSTEAD } : item))
      : items;
  });
  private readonly summary = viewChild(ErrorSummary);

  /** A class is named (SCR-04). One that can't be booked promises no booking. */
  protected readonly notice = computed(() => {
    const from = this.#class();
    if (from) return from.bookable ? `Sign in to book ${from.title}.` : `Sign in to go back to ${from.title}.`;
    return this.#returnPath() ? 'Sign in to continue.' : null;
  });

  protected async signIn(event: Event): Promise<void> {
    event.preventDefault();
    if (this.signInForm().submitting()) return;
    this.submitAttempted.set(true);
    const succeeded = await this.#submit(this.model, this.signInForm, 'Signing in…', async (fields) => {
      try {
        const { email, password } = fields().value();
        await this.#auth.signIn({ email: email.trim(), password });
        return undefined;
      } catch (error) {
        return this.refusal(error);
      }
    });
    // The person went to another page while waiting: its title, focus and address are no longer this page's to change.
    if (this.#destroyRef.destroyed) return;
    if (succeeded) {
      const home = this.#auth.homeUrl();
      const target = safeReturnUrl(this.return(), home);
      // A customer has no back office: sending them there would only refuse them.
      await this.#router.navigateByUrl(!this.#auth.isStaff() && target.startsWith('/office') ? home : target);
    } else {
      document.title = `Error: Sign in | ${this.studioName()}`;
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }

  private refusal(error: unknown): { kind: string; message: string } {
    if (error instanceof ApiError) {
      // 400: an entry the server doesn't even look up, such as a password longer than any can be (E-03).
      if (error.status === 401 || error.status === 400) {
        return { kind: 'credentials', message: SIGN_IN_MESSAGES.credentials };
      }
      if (error.status === 423) {
        // The server decides on every attempt: the lock may have been ended meanwhile, so nothing is held here.
        const retryAt = error.problem?.retryAt;
        const when =
          retryAt && !Number.isNaN(Date.parse(retryAt)) ? `after ${formatStudioDate(retryAt, 'time')}` : null;
        return { kind: 'locked', message: `Too many failed attempts. Try again ${when ?? 'in 15 minutes'}, or` };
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

/** True once: whether this history entry was reached by signing out. The rest of its state is the router's. */
function takeSignedOut(location: Location): string | null {
  const state = location.getState() as Record<string, unknown> | null;
  if (state?.[SIGNED_OUT] !== true) return null;
  const rest = { ...state };
  delete rest[SIGNED_OUT];
  location.replaceState(location.path(true), '', rest);
  return SIGNED_OUT_MESSAGE;
}
