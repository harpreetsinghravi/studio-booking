import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, email, form, maxLength, minLength, required, submit, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import type { Role, UserStatus } from '../../api/types.gen';
import { APP_NAME } from '../../core/app-info';
import { ApiError, toProblem } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { FieldErrors } from '../../shared/util/field-errors';
import { ROLES, ROLE_LABELS, STATUSES, STATUS_DISPLAY } from './user-display';
import { UsersStore } from './users-store';

interface UserFormModel {
  email: string;
  displayName: string;
  roles: Role[];
  status: UserStatus;
  initialPassword: string;
}

const EMPTY: UserFormModel = { email: '', displayName: '', roles: ['USER'], status: 'ACTIVE', initialPassword: '' };

/** Create (no id) and edit (id) a user. Edit uses optimistic locking (ETag / If-Match). */
@Component({
  selector: 'app-user-edit-page',
  imports: [
    RouterLink,
    FormField,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatRadioModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    PageHeader,
    ErrorSummary,
    ErrorState,
  ],
  templateUrl: './user-edit-page.html',
  styleUrl: './user-edit-page.scss',
})
export class UserEditPage {
  readonly #store = inject(UsersStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #injector = inject(Injector);

  /** Route parameter; undefined on /new. */
  readonly id = input<string>();

  protected readonly isNew = computed(() => !this.id());
  protected readonly existing = this.#store.one(this.id);
  protected readonly loadReference = computed(() => toProblem(this.existing.error())?.correlationId);

  /** Form model: reset from the loaded user whenever it (re)loads. */
  protected readonly model = linkedSignal<UserFormModel>(() => {
    if (!this.existing.hasValue()) return { ...EMPTY };
    const user = this.existing.value();
    return {
      email: user.email,
      displayName: user.displayName,
      roles: [...user.roles],
      status: user.status,
      initialPassword: '',
    };
  });

  protected readonly userForm = form(this.model, (path) => {
    required(path.displayName, { message: 'Enter a display name' });
    maxLength(path.displayName, 100, { message: 'Display name must be 100 characters or fewer' });
    validate(path.roles, ({ value }) =>
      value().length === 0 ? { kind: 'required', message: 'Select at least one role' } : null,
    );
    required(path.email, { message: 'Enter an email address', when: () => this.isNew() });
    email(path.email, { message: 'Enter an email address in the correct format, like name@example.com' });
    maxLength(path.email, 254, { message: 'Email address must be 254 characters or fewer' });
    required(path.initialPassword, { message: 'Enter an initial password', when: () => this.isNew() });
    minLength(path.initialPassword, 12, {
      message: 'Initial password must be at least 12 characters',
      when: () => this.isNew(),
    });
    maxLength(path.initialPassword, 128, { message: 'Initial password must be 128 characters or fewer' });
  });

  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matchers = {
    email: this.errors.matcher(this.userForm.email),
    displayName: this.errors.matcher(this.userForm.displayName),
    roles: this.errors.matcher(this.userForm.roles),
    initialPassword: this.errors.matcher(this.userForm.initialPassword),
  };
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary(
          [
            ['user-email', this.userForm.email],
            ['user-display-name', this.userForm.displayName],
            ['user-roles', this.userForm.roles],
            ['user-initial-password', this.userForm.initialPassword],
          ],
          this.userForm().errors(),
        )
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);

  protected readonly roles = ROLES;
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly statuses = STATUSES;
  protected readonly statusDisplay = STATUS_DISPLAY;
  protected readonly heading = computed(() =>
    this.isNew() ? 'Add user' : this.existing.hasValue() ? `Edit ${this.existing.value().displayName}` : 'Edit user',
  );

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.submitAttempted.set(true);
    const saved = await submit(this.userForm, async (fields) => {
      const value = fields().value();
      try {
        if (this.isNew()) {
          const { data } = await this.#store.create({
            email: value.email,
            displayName: value.displayName,
            roles: value.roles,
            initialPassword: value.initialPassword,
          });
          this.#notifier.success(`${data.displayName} added`);
        } else {
          const id = this.id() ?? '';
          const etag = this.existing.headers()?.get('ETag') ?? '';
          const { data } = await this.#store.update(id, etag, {
            displayName: value.displayName,
            roles: value.roles,
            status: value.status,
          });
          this.#notifier.success(`Changes to ${data.displayName} saved`);
        }
        return undefined;
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.status === 412) {
          return {
            kind: 'stale',
            message:
              'Someone else changed this user while you were editing. Reload the page to see their changes, then save again.',
          };
        }
        if (error.status === 409) {
          return {
            kind: 'conflict',
            message: error.problem?.detail ?? 'A user with this email address already exists',
            fieldTree: fields.email,
          };
        }
        if (error.status === 422) {
          // Business rule (e.g. removing your own administrator role): explain it at form level.
          return { kind: 'rule', message: error.problem?.detail ?? 'This change isn’t allowed.' };
        }
        if (error.fieldErrors.length > 0) {
          return error.fieldErrors.map((fieldError) => ({
            kind: 'server',
            message: fieldError.message,
            fieldTree: fields[fieldError.field as keyof UserFormModel] ?? fields,
          }));
        }
        return { kind: 'server', message: 'Changes couldn’t be saved. Try again in a moment.' };
      }
    });
    if (saved) {
      await this.#router.navigate(['/admin/users']);
    } else {
      document.title = `Error: ${this.heading()} · ${APP_NAME}`;
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }
}
