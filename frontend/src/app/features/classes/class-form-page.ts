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
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { UnsavedPage, UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ErrorSummary, ErrorSummaryItem } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { formatDurationInWords } from '../../shared/util/class-format';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate, keepTogether, studioInstant } from '../../shared/util/studio-date';
import { Attempts, ClassEditorStore, SimilarClass } from './class-editor-store';
import { ClassFormModel, DURATIONS, EMPTY_CLASS, classSchema, toClassInput } from './class-form-model';

export const CLASS_CREATED = 'Class created. It’s on the public schedule.';
const NOT_SAVED = 'We couldn’t save this class. Nothing was changed. Try again.';
// In the summary the link to the schedule sits inside the sentence; in a notice the same words have no link.
const UNCONFIRMED_LEAD = 'We couldn’t confirm whether the class was saved. Check the';
const UNCONFIRMED_END = ' before you try again.';
const UNCONFIRMED = `${UNCONFIRMED_LEAD} public schedule${UNCONFIRMED_END}`;
const SIMILAR =
  'We couldn’t confirm whether this was saved. A class with this title, time and teacher is already on the schedule. ' +
  'Check it before you create another.';
/** The class page's words for a booking made after the cancel-by time. */
const TOO_LATE_TO_CANCEL = 'This class starts in less than 24 hours, so this booking can’t be cancelled online.';
const DAY_MS = 86_400_000;

/** What outlives the page when the session ends: the entries, and what of them may already have been saved. */
interface KeptClassForm {
  readonly model: ClassFormModel;
  readonly attempts: Attempts;
}

/** SCR-12, create (US-08). Edit and copy arrive in 1b. */
@Component({
  selector: 'app-class-form-page',
  imports: [
    FormField,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    ErrorSummary,
    Field,
    PageHeader,
  ],
  providers: [ClassEditorStore],
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)', '(keyup)': 'revealFocused($event)' },
  templateUrl: './class-form-page.html',
  styleUrl: './class-form-page.scss',
})
export class ClassFormPage implements UnsavedPage {
  readonly #store = inject(ClassEditorStore);
  readonly #document = inject(DOCUMENT);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #injector = inject(Injector);
  readonly #submit = injectFormSubmit();
  readonly #work = inject(UnsavedWork);
  readonly #ownerId = this.#auth.user()?.id ?? '';
  #discarded = false;
  #left = false;
  #saved = false;

  protected readonly teachers = this.#store.teachers;
  protected readonly teacherOptions = computed(() => (this.teachers.hasValue() ? this.teachers.value().content : []));
  protected readonly durations = DURATIONS.map((minutes) => ({
    value: String(minutes),
    label: formatDurationInWords(minutes),
  }));

  /** What this person had entered, and sent, when their session ended, if anything. */
  readonly #kept = this.#work.take<KeptClassForm>(this.#ownerId);
  protected readonly model = signal(this.#kept?.model ?? structuredClone(EMPTY_CLASS));
  protected readonly classForm = form(this.model, (path) => apply(path, classSchema));

  protected readonly submitAttempted = signal(false);
  /** A class that may be the one just sent: linked to, never claimed as the new one. */
  protected readonly similarId = signal<string | null>(null);
  /** Safari draws no picker button on a date field, so the field gets one. Elsewhere the browser's own is used. */
  protected readonly needsDateButton = globalThis.CSS?.supports('font', '-apple-system-body') ?? false;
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
    const items = this.errors.summary(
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
    // The clock-change reasons say "This time …": in the list they have to name their field.
    const clock = fields
      .start()
      .errors()
      .filter((error) => error.kind.endsWith('-local-time'))
      .map((error) => error.message);
    return items.map((item) => this.#forSummary(item, clock));
  });
  private readonly summary = viewChild(ErrorSummary);

  /** A new tab for both links: looking must not cost the form. */
  #forSummary(item: ErrorSummaryItem, clock: readonly (string | undefined)[]): ErrorSummaryItem {
    if (clock.includes(item.message)) return { ...item, message: `Start time: ${item.message}` };
    if (item.message === UNCONFIRMED) {
      const link = { href: '/', text: 'public schedule (opens in a new tab)', after: UNCONFIRMED_END };
      return { message: UNCONFIRMED_LEAD, link };
    }
    const id = this.similarId();
    if (item.message === SIMILAR && id) {
      return { ...item, link: { href: `/classes/${id}`, text: 'See that class (opens in a new tab)' } };
    }
    return item;
  }

  /** "Ends …" under the time fields, only for a start that exists exactly once (the server says why otherwise). */
  protected readonly preview = computed(() => {
    const { start, durationMinutes } = this.model();
    const instant = start.date && start.time ? studioInstant(start.date, start.time) : null;
    if (!instant || !durationMinutes) return null;
    const end = new Date(instant.getTime() + Number(durationMinutes) * 60_000);
    const cancelBy = new Date(instant.getTime() - DAY_MS);
    const now = Date.now();
    // Never a time that has passed (FR-32). A start in the past has nothing to say about cancelling at all.
    let cancelling = '';
    if (cancelBy.getTime() > now) cancelling = ` Customers can cancel online until ${formatStudioDate(cancelBy)}.`;
    else if (instant.getTime() > now) cancelling = ` ${TOO_LATE_TO_CANCEL}`;
    return keepTogether(`Ends ${formatStudioDate(end)}.${cancelling}`);
  });

  constructor() {
    if (this.#kept) this.#store.resume(this.#kept.attempts);
    const release = this.#work.register(this);
    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      release();
      // Taken away because the session ended, not left by choice: keep the entries for the next sign-in.
      if (!this.#auth.isAuthenticated() && !this.#discarded && this.unsavedChanges()) {
        this.#work.keep(this.#ownerId, { model: this.model(), attempts: this.#store.attempts });
      }
    });
  }

  discard(): void {
    this.#discarded = true;
  }

  /** The time field also shows what the server said about the start as a whole. */
  protected timeError(): string | null {
    return this.errors.message(this.classForm.start.time) ?? this.errors.message(this.classForm.start);
  }

  unsavedChanges(): string | null {
    const untouched = JSON.stringify(this.model()) === JSON.stringify(EMPTY_CLASS);
    const title = this.model().title.trim();
    return this.#saved || untouched ? null : `what you’ve entered for ${title || 'this class'}`;
  }

  protected openDatePicker(event: Event): void {
    const input = (event.currentTarget as HTMLElement).closest('mat-form-field')?.querySelector('input');
    input?.focus();
    // `click()`, not `showPicker()`: Safari has accepted `showPicker()` without opening anything (WebKit bug 257308).
    input?.click();
  }

  /** Tabbing to a field brings it, with its hint, clear of the bar at the bottom (WCAG 2.4.11). */
  protected revealFocused(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    (event.target as HTMLElement).closest('app-field')?.scrollIntoView?.({ block: 'nearest' });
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
    this.similarId.set(null);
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
        if (error instanceof SimilarClass) {
          this.similarId.set(error.id);
          if (this.#left) this.#notifier.error(SIMILAR);
          return { kind: 'server', message: SIMILAR };
        }
        if (error instanceof UnconfirmedChange) {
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
