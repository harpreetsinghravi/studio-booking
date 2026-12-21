import { Component, Injector, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormField, email, form, required, submit } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { APP_NAME } from '../../core/app-info';
import { AuthStore } from '../../core/auth/auth-store';
import { safeReturnUrl } from '../../core/auth/guards';
import { ApiError } from '../../core/http/api-error';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { FieldErrors } from '../../shared/util/field-errors';

@Component({
  selector: 'app-login-page',
  imports: [
    FormField,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    ErrorSummary,
  ],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
})
export class LoginPage {
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);

  /** From the `returnUrl` query parameter (withComponentInputBinding). */
  readonly returnUrl = input<string>();

  protected readonly appName = APP_NAME;
  protected readonly model = signal({ email: '', password: '' });
  protected readonly loginForm = form(this.model, (path) => {
    required(path.email, { message: 'Enter your email address' });
    email(path.email, { message: 'Enter an email address in the correct format, like name@example.com' });
    required(path.password, { message: 'Enter your password' });
  });

  protected readonly submitAttempted = signal(false);
  protected readonly hidePassword = signal(true);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly emailMatcher = this.errors.matcher(this.loginForm.email);
  protected readonly passwordMatcher = this.errors.matcher(this.loginForm.password);
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary(
          [
            ['login-email', this.loginForm.email],
            ['login-password', this.loginForm.password],
          ],
          this.loginForm().errors(),
        )
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);

  protected async signIn(event: Event): Promise<void> {
    event.preventDefault();
    this.submitAttempted.set(true);
    const succeeded = await submit(this.loginForm, async (fields) => {
      try {
        await this.#auth.signIn(fields().value());
        return undefined;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return { kind: 'credentials', message: 'Email or password is incorrect' };
        }
        if (error instanceof ApiError && error.status === 423) {
          return {
            kind: 'locked',
            message:
              'This account is locked after too many attempts. Try again in 15 minutes or contact your administrator.',
          };
        }
        return { kind: 'unavailable', message: 'Sign-in isn’t available right now. Try again in a moment.' };
      }
    });
    if (succeeded) {
      await this.#router.navigateByUrl(safeReturnUrl(this.returnUrl()));
    } else {
      document.title = `Error: Sign in · ${APP_NAME}`;
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }
}
