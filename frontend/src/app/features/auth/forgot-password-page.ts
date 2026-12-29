import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { injectSignOut } from '../../core/layout/sign-out';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { EmailInput } from '../../shared/ui/email-input/email-input';
import { Field } from '../../shared/ui/field/field';
import { emailAddress } from '../../shared/util/email-rules';
import { tryAgainIn } from '../../shared/util/wait-minutes';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { telHref } from '../../shared/util/tel-href';
import { ForgotPasswordStore } from './forgot-password-store';

const FAILED = 'We couldn’t send the link. Try again in a moment.';

/** SCR-06 forgot password, for customers and staff. */
@Component({
  selector: 'app-forgot-password-page',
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
  templateUrl: './forgot-password-page.html',
  styleUrls: ['./auth-card.scss', './forgot-password-page.scss'],
})
export class ForgotPasswordPage {
  readonly #store = inject(ForgotPasswordStore);
  readonly #injector = inject(Injector);
  readonly #studio = inject(StudioStore);
  readonly #title = inject(Title);
  readonly #submit = injectFormSubmit();
  protected readonly auth = inject(AuthStore);
  /** Signed in: "Back to sign in" must end that session first, or it returns to it. */
  protected readonly signOut = injectSignOut();
  /** `account`: reached from the password section of one's own account (withComponentInputBinding). */
  readonly from = input<string>();
  /** Where "back" leads for somebody who came from their own account and is still signed in; null otherwise. */
  protected readonly backTo = computed(() => {
    if (this.from() !== 'account' || !this.auth.isAuthenticated()) return null;
    return this.auth.isStaff()
      ? { route: '/office/profile', text: 'Back to your profile' }
      : { route: '/my/account', text: 'Back to My account' };
  });
  protected readonly studioPhone = computed(() => this.#studio.details()?.phone);
  protected readonly telHref = telHref;

  protected readonly model = signal({ email: '' });
  protected readonly resetForm = form(this.model, (path) => {
    emailAddress(path.email, 'lookup', 'Enter your email address');
  });

  protected readonly sent = signal(false);
  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly emailMatcher = this.errors.matcher(this.resetForm.email);
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary([['reset-email', this.resetForm.email]], this.resetForm().errors())
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);
  private readonly confirmation = viewChild<ElementRef<HTMLElement>>('confirmation');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');

  /** Back to the form, with the address still there to be checked. */
  protected tryAgain(): void {
    this.submitAttempted.set(false);
    this.sent.set(false);
    afterNextRender(() => this.emailInput()?.nativeElement.focus(), { injector: this.#injector });
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.resetForm().submitting()) return;
    this.submitAttempted.set(true);
    const succeeded = await this.#submit(this.model, this.resetForm, 'Sending…', async (fields) => {
      try {
        await this.#store.requestLink(fields().value().email.trim());
        return undefined;
      } catch (error) {
        if (error instanceof ApiError && error.isCsrfRefusal) await this.auth.refreshCsrfToken();
        return { kind: 'server', message: refusal(error) };
      }
    });
    const prefix = succeeded ? '' : 'Error: ';
    this.#title.setTitle(`${prefix}Reset your password | ${this.#studio.name()}`);
    this.sent.set(succeeded);
    afterNextRender(() => (succeeded ? this.confirmation()?.nativeElement.focus() : this.summary()?.focus()), {
      injector: this.#injector,
    });
  }
}

/** 429: the server's own wait when it sends one, otherwise the wording of SCR-06. */
function refusal(error: unknown): string {
  if (!(error instanceof ApiError) || error.status !== 429) return FAILED;
  return `Too many requests. ${tryAgainIn(error.retryAfter)}`;
}
