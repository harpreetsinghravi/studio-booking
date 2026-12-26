import { Component, DestroyRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, form, required, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import type { StaffAccount, StaffRole } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { EmailInput } from '../../shared/ui/email-input/email-input';
import { Field } from '../../shared/ui/field/field';
import { EMAIL_FORMAT, emailAddress } from '../../shared/util/email-rules';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { textLength } from '../../shared/util/text-length';
import { StaffStore } from './staff-store';

const EMAIL_IN_USE = 'This email address is already in use';

const invitation = (email: string) => `invite ${email.trim().toLowerCase()}`;

/**
 * SCR-15 "Invite a staff member" dialog (AC-03.1, AC-03.4, AC-03.5). Closes with the new account. It announces the
 * outcome itself, so that Esc during sending (G7) cannot lose the confirmation or the failure.
 */
@Component({
  selector: 'app-invite-staff-dialog',
  imports: [
    FormField,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatButtonModule,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    EmailInput,
  ],
  templateUrl: './invite-staff-dialog.html',
  styleUrl: './role-field.scss',
})
export class InviteStaffDialog {
  readonly #store = inject(StaffStore);
  readonly #ref = inject<MatDialogRef<InviteStaffDialog, StaffAccount>>(MatDialogRef);
  readonly #injector = inject(Injector);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #submit = injectFormSubmit();
  #closed = false;

  protected readonly model = signal<{ name: string; email: string; role: StaffRole }>({
    name: '',
    email: '',
    role: 'TEACHER',
  });
  protected readonly inviteForm = form(this.model, (path) => {
    required(path.name, { message: 'Enter a name' });
    // Not maxLength(): it counts UTF-16 units, the contract counts characters.
    validate(path.name, ({ value }) =>
      textLength(value()) > 100 ? { kind: 'max-length', message: 'Use 100 characters or fewer' } : null,
    );
    emailAddress(path.email, 'store', EMAIL_FORMAT);
  });

  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly nameMatcher = this.errors.matcher(this.inviteForm.name);
  protected readonly emailMatcher = this.errors.matcher(this.inviteForm.email);
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary(
          [
            ['invite-name', this.inviteForm.name],
            ['invite-email', this.inviteForm.email],
          ],
          this.inviteForm().errors(),
        )
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);

  /** Tries that got no answer, also from an earlier opening of this dialog. */
  readonly #lostAnswers = inject(LostAnswers);
  readonly #askedBy = this.#auth.user()?.id ?? '';

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.inviteForm().submitting()) return;
    this.submitAttempted.set(true);
    const sent = await this.#submit(this.model, this.inviteForm, 'Sending…', async (fields) => {
      const value = fields().value();
      try {
        const { account, readBack } = await this.#store.invite({
          name: value.name.trim(),
          email: value.email.trim(),
          role: value.role,
        });
        this.#lostAnswers.set(this.#askedBy, invitation(value.email), false);
        // What was read back cannot be dated, so nothing is claimed about when its email left.
        if (readBack) {
          this.#notifier.info(
            `${account.email} already has an invitation. If the email doesn’t arrive, deactivate the account and invite them again.`,
          );
        } else {
          this.#notifier.success(`Invitation sent to ${account.email}. The link works for 72 hours.`);
        }
        this.#ref.close(account);
        return undefined;
      } catch (error) {
        if (error instanceof UnconfirmedChange) {
          this.#lostAnswers.set(this.#askedBy, invitation(value.email), true);
          const message = `We couldn’t confirm whether the invitation to ${value.email.trim()} was sent. Check the list before you try again.`;
          this.#store.accounts.reload();
          if (!this.#closed) return { kind: 'server', message };
          this.#notifier.error(message);
          return undefined;
        }
        if (!(error instanceof ApiError)) throw error;
        // The session ended or the role changed (another tab): the 401/403 page takes over (error interceptor).
        // A CSRF refusal is neither: nothing was sent, so say so below and let a retry use a new token.
        if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
        else if (error.status === 401 || error.status === 403) {
          this.#ref.close();
          return undefined;
        }
        // An earlier try without an answer may have invited them.
        const failed = this.#lostAnswers.has(this.#askedBy, invitation(value.email))
          ? `We’re not sure whether the invitation to ${value.email.trim()} was sent. Check the list before you try again.`
          : 'We couldn’t send the invitation. Nothing was saved. Try again.';
        if (this.#closed) {
          this.#notifier.error(failed);
          return undefined;
        }
        if (error.status === 409) {
          return { kind: 'email-in-use', message: EMAIL_IN_USE, fieldTree: fields.email };
        }
        if (error.status === 400 && error.fieldErrors.length > 0) {
          return error.fieldErrors.map((fieldError) => ({
            kind: fieldError.code,
            message: fieldError.message,
            fieldTree: fields[fieldError.field as 'name' | 'email' | 'role'] ?? fields,
          }));
        }
        return { kind: 'server', message: failed };
      }
    });
    if (!sent && !this.#closed) afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }
}
