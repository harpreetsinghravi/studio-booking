import { Component, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, email, form, maxLength, required, submit } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import type { StaffAccount, StaffRole } from '../../api/types.gen';
import { ApiError } from '../../core/http/api-error';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { FieldErrors } from '../../shared/util/field-errors';
import { StaffStore } from './staff-store';

const EMAIL_FORMAT = 'Enter an email address like name@example.com';
const EMAIL_IN_USE = 'This email address is already in use';

/** SCR-15 "Invite a staff member" dialog (AC-03.1, AC-03.4, AC-03.5). Closes with the new account. */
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
  ],
  templateUrl: './invite-staff-dialog.html',
  styleUrl: './invite-staff-dialog.scss',
})
export class InviteStaffDialog {
  readonly #store = inject(StaffStore);
  readonly #ref = inject<MatDialogRef<InviteStaffDialog, StaffAccount>>(MatDialogRef);
  readonly #injector = inject(Injector);

  protected readonly model = signal<{ name: string; email: string; role: StaffRole }>({
    name: '',
    email: '',
    role: 'TEACHER',
  });
  protected readonly inviteForm = form(this.model, (path) => {
    required(path.name, { message: 'Enter a name' });
    maxLength(path.name, 100, { message: 'Use 100 characters or fewer' });
    required(path.email, { message: EMAIL_FORMAT });
    email(path.email, { message: EMAIL_FORMAT });
    maxLength(path.email, 254, { message: 'Use 254 characters or fewer' });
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

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    this.submitAttempted.set(true);
    const sent = await submit(this.inviteForm, async (fields) => {
      const value = fields().value();
      try {
        const account = await this.#store.invite({
          name: value.name.trim(),
          email: value.email.trim(),
          role: value.role,
        });
        this.#ref.close(account);
        return undefined;
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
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
        return { kind: 'server', message: 'We couldn’t send the invitation. Nothing was saved. Try again.' };
      }
    });
    if (!sent) afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }
}
