import {
  Component,
  DOCUMENT,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, apply, form } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { formatDuration } from '../../shared/util/class-format';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate, studioInstant } from '../../shared/util/studio-date';
import { ClassEditorStore } from './class-editor-store';
import { DURATIONS, EMPTY_CLASS, classSchema, toClassInput } from './class-form-model';
import type { HasUnsavedChanges } from './unsaved-changes-guard';

export const CLASS_CREATED = 'Class created. It’s on the public schedule.';
const NOT_SAVED = 'We couldn’t save this class. Nothing was changed. Try again.';
const UNCONFIRMED = 'We couldn’t confirm whether the class was saved. Check the schedule before you try again.';
const DAY_MS = 86_400_000;

/** SCR-12, create (US-08). Edit and copy arrive in 1b. */
@Component({
  selector: 'app-class-form-page',
  imports: [
    FormField,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    PageHeader,
  ],
  providers: [ClassEditorStore],
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
  templateUrl: './class-form-page.html',
  styleUrl: './class-form-page.scss',
})
export class ClassFormPage implements HasUnsavedChanges {
  readonly #store = inject(ClassEditorStore);
  readonly #document = inject(DOCUMENT);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #injector = inject(Injector);
  readonly #submit = injectFormSubmit();
  #left = false;
  #saved = false;

  protected readonly teachers = this.#store.teachers;
  protected readonly teacherOptions = computed(() => (this.teachers.hasValue() ? this.teachers.value().content : []));
  protected readonly durations = DURATIONS.map((minutes) => ({
    value: String(minutes),
    label: formatDuration(minutes),
  }));

  protected readonly model = signal(structuredClone(EMPTY_CLASS));
  protected readonly classForm = form(this.model, (path) => apply(path, classSchema));

  protected readonly submitAttempted = signal(false);
  protected readonly unconfirmed = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matchers = {
    title: this.errors.matcher(this.classForm.title),
    description: this.errors.matcher(this.classForm.description),
    teacher: this.errors.matcher(this.classForm.teacherId),
    date: this.errors.matcher(this.classForm.start.date),
    time: { isErrorState: () => this.timeError() !== null },
    duration: this.errors.matcher(this.classForm.durationMinutes),
    capacity: this.errors.matcher(this.classForm.capacity),
    price: this.errors.matcher(this.classForm.price),
  };

  protected readonly summaryItems = computed(() => {
    if (!this.submitAttempted()) return [];
    const fields = this.classForm;
    return this.errors.summary(
      [
        ['class-title', fields.title],
        ['class-description', fields.description],
        ['class-teacher', fields.teacherId],
        ['class-date', fields.start.date],
        ['class-time', fields.start.time],
        ['class-time', fields.start],
        ['class-duration', fields.durationMinutes],
        ['class-capacity', fields.capacity],
        ['class-price', fields.price],
      ],
      fields().errors(),
    );
  });
  private readonly summary = viewChild(ErrorSummary);

  /** "Ends …" under the time fields, only for a start that exists exactly once (the server says why otherwise). */
  protected readonly preview = computed(() => {
    const { start, durationMinutes } = this.model();
    const instant = start.date && start.time ? studioInstant(start.date, start.time) : null;
    if (!instant || !durationMinutes) return null;
    const end = new Date(instant.getTime() + Number(durationMinutes) * 60_000);
    const cancelBy = new Date(instant.getTime() - DAY_MS);
    return `Ends ${formatStudioDate(end)}. Customers can cancel online until ${formatStudioDate(cancelBy)}.`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
  }

  /** The time field also shows what the server said about the start as a whole. */
  protected timeError(): string | null {
    return this.errors.message(this.classForm.start.time) ?? this.errors.message(this.classForm.start);
  }

  unsavedChanges(): string | null {
    const untouched = JSON.stringify(this.model()) === JSON.stringify(EMPTY_CLASS);
    return this.#saved || untouched ? null : 'what you’ve entered for this class';
  }

  protected cancel(): void {
    void this.#router.navigateByUrl('/office');
  }

  protected reloadTeachers(): void {
    this.teachers.reload();
    this.#document.getElementById('class-teacher')?.focus();
  }

  /** A browser reload or closed tab asks too. */
  protected warnBeforeUnload(event: Event): void {
    if (this.unsavedChanges()) event.preventDefault();
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.classForm().submitting()) return;
    this.submitAttempted.set(true);
    this.unconfirmed.set(false);
    const created = await this.#submit(this.model, this.classForm, 'Saving…', async (fields) => {
      const input = toClassInput(fields().value());
      const teacher = this.teacherOptions().find((option) => option.id === input.teacherId);
      try {
        const id = await this.#store.create(input, teacher?.name ?? '');
        this.#saved = true;
        this.#notifier.success(CLASS_CREATED);
        if (!this.#left) await this.#router.navigate(['/classes', id]);
        return undefined;
      } catch (error) {
        if (error instanceof UnconfirmedChange) {
          this.unconfirmed.set(true);
          if (this.#left) this.#notifier.error(UNCONFIRMED);
          return { kind: 'server', message: UNCONFIRMED };
        }
        if (!(error instanceof ApiError)) throw error;
        // A CSRF refusal is not a sign-out: nothing was sent, and a retry uses a new token. Any other 401 or 403
        // means the signed-out or refused page is taking over (error interceptor).
        if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
        else if (error.status === 401 || error.status === 403) return undefined;
        if (this.#left) {
          this.#notifier.error(NOT_SAVED);
          return undefined;
        }
        if (error.status === 400 && error.fieldErrors.length > 0) {
          const targets = {
            title: fields.title,
            description: fields.description,
            startLocal: fields.start,
            durationMinutes: fields.durationMinutes,
            teacherId: fields.teacherId,
            capacity: fields.capacity,
            priceUsd: fields.price,
          };
          // The person who was chosen may have left the team since the list was read.
          if (error.fieldErrors.some((e) => e.field === 'teacherId')) this.teachers.reload();
          return error.fieldErrors.map((fieldError) => ({
            kind: fieldError.code,
            message: fieldError.message,
            fieldTree: targets[fieldError.field as keyof typeof targets] ?? fields,
          }));
        }
        return { kind: 'server', message: NOT_SAVED };
      }
    });
    if (!created && !this.#left) afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }
}
