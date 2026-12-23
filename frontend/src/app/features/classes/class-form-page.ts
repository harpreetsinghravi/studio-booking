import {
  Component,
  DOCUMENT,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FieldTree, FormField, apply, disabled, form, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { StaffClass } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange, isBusy } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { UnsavedPage, UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { ErrorSummary, ErrorSummaryItem } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { formatDurationInWords } from '../../shared/util/class-format';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate, keepTogether, studioInstant } from '../../shared/util/studio-date';
import { Attempts, ClassEditorStore, SimilarClass } from './class-editor-store';
import {
  ClassFormModel,
  DURATIONS,
  EMPTY_CLASS,
  classSchema,
  mergeStale,
  sameClass,
  toClassInput,
  toClassModel,
} from './class-form-model';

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
export const CHANGES_SAVED = 'Changes saved.';
const UPDATE_UNCONFIRMED =
  'We couldn’t confirm whether your changes were saved. Your entries are still here: press Save changes to try again.';
const TIME_LOCKED = 'People are booked on this class. Cancel it and create a new one to change the time.';
const STARTED = 'This class has started and can’t be edited.';
const CANCELLED = 'This class has been cancelled and can’t be edited.';
const BUSY = 'This class was busy, so your changes weren’t saved. Your entries are still here: try again in a moment.';
const DELETED = 'This class has been deleted. Your changes were not saved.';
const DAY_MS = 86_400_000;

/** What the form started from: the class being edited or copied. */
interface Loaded {
  readonly title: string;
  readonly teacherId: string;
  readonly teacherName: string;
  /** What "no changes" looks like. */
  readonly baseline: ClassFormModel;
  readonly etag: string;
  /** Someone is booked or waiting: date, start time and length stay (FR-60). */
  readonly timeLocked: boolean;
  /** Why nothing can be changed any more, or null. */
  readonly closed: string | null;
}

/** What outlives the page when the session ends: the entries, and what of them may already have been saved. */
interface KeptClassForm {
  /** Which form it was: "new", "copy:<id>" or "edit:<id>". Only that one gets it back. */
  readonly form: string;
  readonly model: ClassFormModel;
  readonly baseline: ClassFormModel;
  readonly etag: string;
  readonly attempts: Attempts;
}

/** SCR-12: create (US-08), edit (US-12) and copy (US-13). */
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
    ErrorState,
    ErrorSummary,
    Field,
    PageHeader,
    SlowNotice,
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
  readonly #route = inject(ActivatedRoute).snapshot;
  /** `/office/classes/:id/edit`. */
  readonly #editId: string | null = this.#route.paramMap.get('id');
  /** `?copyOf=:id` on the new-class form. */
  readonly #copyId: string | null = this.#editId ? null : this.#route.queryParamMap.get('copyOf');
  readonly #formKey = this.#editId ? `edit:${this.#editId}` : this.#copyId ? `copy:${this.#copyId}` : 'new';

  protected readonly editing = this.#editId !== null;
  protected readonly copying = this.#copyId !== null;
  protected readonly source = this.#store.source;
  protected readonly loaded = signal<Loaded | null>(null);
  /** The form waits for the class it starts from. */
  protected readonly ready = computed(() => (!this.editing && !this.copying) || this.loaded() !== null);
  protected readonly notFound = computed(() => {
    const error = this.source.error();
    // A made-up id is refused as a bad request, a deleted one as not found.
    return !!error && [400, 404].includes((error as { status?: number }).status ?? 0);
  });
  protected readonly closed = computed(() => this.loaded()?.closed ?? null);
  protected readonly timeLocked = computed(() => this.editing && (this.loaded()?.timeLocked ?? false));
  protected readonly crumbTitle = computed(() => this.loaded()?.title);
  /** A refusal or an unknown outcome of an edit. Kept here because a disabled form holds no errors. */
  protected readonly problem = signal<ErrorSummaryItem | null>(null);

  protected readonly teachers = this.#store.teachers;
  protected readonly teacherOptions = computed(() => (this.teachers.hasValue() ? this.teachers.value().content : []));
  protected readonly durations = DURATIONS.map((minutes) => ({
    value: String(minutes),
    label: formatDurationInWords(minutes),
  }));

  /** What the class's teacher is offered as while the list has no entry for them. */
  protected readonly unlistedTeacher = computed(() => {
    const loaded = this.loaded();
    if (!loaded || this.teacherOptions().some((option) => option.id === loaded.teacherId)) return null;
    // Only a list that has answered can say they have left (SCR-12).
    const left = this.teachers.hasValue();
    return {
      id: loaded.teacherId,
      left,
      label: left ? `${loaded.teacherName} (no longer on the team)` : loaded.teacherName,
    };
  });

  /** What this person had entered, and sent, when their session ended, if anything. */
  readonly #kept = this.#work.take<KeptClassForm>(this.#ownerId, (kept) => kept.form === this.#formKey);
  protected readonly model = signal(this.#kept?.model ?? structuredClone(EMPTY_CLASS));
  protected readonly classForm = form(this.model, (path) => {
    apply(path, classSchema);
    validate(path.teacherId, ({ value }) => {
      const unlisted = this.unlistedTeacher();
      return unlisted?.left && value() === unlisted.id
        ? { kind: 'left', message: 'Choose a teacher who is still on the team' }
        : null;
    });
    disabled(path, () => this.closed() !== null);
    disabled(path.start, () => this.timeLocked());
    disabled(path.durationMinutes, () => this.timeLocked());
  });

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
    const problem = this.problem();
    const fields = this.classForm;
    if (!this.submitAttempted()) return [];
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
    const all = items.map((item) => this.#forSummary(item, clock));
    return problem ? [problem, ...all] : all;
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
    const sourceId = this.#editId ?? this.#copyId;
    if (sourceId) this.#store.open(sourceId);
    // Once: a later read of the class never overwrites what is being typed.
    effect(() => {
      if (!sourceId || !this.source.hasValue() || this.loaded()) return;
      const item = this.source.value();
      const etag = this.source.headers()?.get('ETag') ?? '';
      untracked(() => this.#start(item, etag));
    });
    const release = this.#work.register(this);
    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      release();
      // Taken away because the session ended, not left by choice: keep the entries for the next sign-in.
      if (!this.#auth.isAuthenticated() && !this.#discarded && this.unsavedChanges()) {
        this.#work.keep(this.#ownerId, {
          form: this.#formKey,
          model: this.model(),
          baseline: this.#baseline(),
          etag: this.loaded()?.etag ?? '',
          attempts: this.#store.attempts,
        });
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
    if (this.#saved || !this.ready() || this.closed()) return null;
    if (JSON.stringify(this.model()) === JSON.stringify(this.#baseline())) return null;
    if (this.editing) return `your changes to ${this.loaded()?.title}`;
    return `what you’ve entered for ${this.model().title.trim() || 'this class'}`;
  }

  #baseline(): ClassFormModel {
    return this.loaded()?.baseline ?? EMPTY_CLASS;
  }

  /** Fills the form from the class being edited or copied. */
  #start(item: StaffClass, etag: string): void {
    const current = toClassModel(item);
    // A copy starts without a date and time (AC-13.1).
    const fresh = this.editing ? current : { ...current, start: { date: '', time: '' } };
    const locked = this.editing && item.timeLocked;
    this.loaded.set({
      title: item.title,
      teacherId: item.teacherId,
      teacherName: item.teacherName,
      baseline: this.#kept?.baseline ?? fresh,
      // Entries that come back keep the version they were made against: saving them says if it has moved on.
      etag: this.#kept?.etag || etag,
      timeLocked: locked,
      closed: this.editing ? closedReason(item) : null,
    });
    if (!this.#kept) this.model.set(fresh);
    else if (locked)
      this.model.update((model) => ({ ...model, start: current.start, durationMinutes: current.durationMinutes }));
  }

  protected reloadClass(): void {
    this.source.reload();
    this.#document.querySelector<HTMLElement>('main h1')?.focus();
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
    void this.#router.navigateByUrl('/office/classes');
  }

  protected reloadTeachers(): void {
    this.teachers.reload();
    this.#document.getElementById('class-teacher')?.focus();
  }

  /** A browser reload or closed tab asks too. */
  protected warnBeforeUnload(event: Event): void {
    if (this.unsavedChanges()) event.preventDefault();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.classForm().submitting() || this.closed()) return;
    this.submitAttempted.set(true);
    this.similarId.set(null);
    this.problem.set(null);
    if (this.editing) await this.#update(this.#editId as string);
    else await this.#create();
  }

  async #create(): Promise<void> {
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
        if (error.status === 400 && error.fieldErrors.length > 0) return this.#fieldErrors(error, fields);
        return { kind: 'server', message: NOT_SAVED };
      }
    });
    if (!created) this.#focusSummary();
  }

  #focusSummary(): void {
    if (!this.#left) afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }

  async #update(id: string): Promise<void> {
    const saved = await this.#submit(this.model, this.classForm, 'Saving…', async (fields) => {
      const loaded = this.loaded() as Loaded;
      const model = fields().value();
      const notSaved = `Your changes to ${loaded.title} were not saved.`;
      try {
        const outcome = await this.#store.update(id, toClassInput(model), loaded.etag, (current) =>
          sameClass(model, toClassModel(current)),
        );
        if (outcome.kind === 'saved') {
          this.#saved = true;
          this.#notifier.success(this.#left ? `Changes to ${loaded.title} saved.` : CHANGES_SAVED);
          if (!this.#left) await this.#router.navigateByUrl('/office/classes');
          return undefined;
        }
        if (this.#left) {
          this.#notifier.error(`${notSaved} Someone else had changed the class.`);
          return undefined;
        }
        return { kind: 'server', message: this.#merge(loaded, outcome.latest, outcome.etag) };
      } catch (error) {
        if (error instanceof UnconfirmedChange) {
          if (this.#left)
            this.#notifier.error(`We couldn’t confirm whether your changes to ${loaded.title} were saved.`);
          return { kind: 'server', message: UPDATE_UNCONFIRMED };
        }
        if (!(error instanceof ApiError)) throw error;
        if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
        else if (error.status === 401 || error.status === 403) return undefined;
        if (this.#left) {
          this.#notifier.error(notSaved);
          return undefined;
        }
        if (error.status === 404) {
          this.#close(DELETED);
          this.problem.set({ message: DELETED, link: { route: '/office/classes', text: 'Go to classes' } });
          return undefined;
        }
        switch (error.problem?.type.split('/').pop()) {
          case 'time-locked':
            this.#lockTime(loaded);
            return {
              kind: 'server',
              message: `${error.problem.detail ?? TIME_LOCKED} The time and length were put back. Your other changes are not saved yet.`,
            };
          case 'class-started':
            await this.#showAsItIs(id, STARTED);
            return undefined;
          case 'class-cancelled':
            await this.#showAsItIs(id, CANCELLED);
            return undefined;
          case 'capacity-below-booked': {
            const lowest = error.problem.lowestAllowed ?? 1;
            const booked = lowest === 1 ? '1 person is' : `${lowest} people are`;
            return {
              kind: 'capacity',
              message: error.problem.detail ?? `${booked} booked. Lowest allowed: ${lowest}`,
              fieldTree: fields.capacity,
            };
          }
        }
        if (error.status === 400 && error.fieldErrors.length > 0) return this.#fieldErrors(error, fields);
        return { kind: 'server', message: isBusy(error) ? BUSY : NOT_SAVED };
      }
    });
    if (!saved || this.problem()) this.#focusSummary();
  }

  /** A stale edit: keeps what was typed, takes in the other person's changes, and says which is which. */
  #merge(loaded: Loaded, latest: StaffClass, etag: string): string {
    const theirs = toClassModel(latest);
    const merged = mergeStale(loaded.baseline, this.model(), theirs);
    const locked = latest.timeLocked;
    const model = locked
      ? { ...merged.model, start: theirs.start, durationMinutes: theirs.durationMinutes }
      : merged.model;
    this.loaded.set({
      title: latest.title,
      teacherId: latest.teacherId,
      teacherName: latest.teacherName,
      baseline: theirs,
      etag,
      timeLocked: locked,
      closed: closedReason(latest),
    });
    this.model.set(model);
    const closed = closedReason(latest);
    if (closed) {
      this.model.set(theirs);
      this.problem.set({ message: `${closed} Your changes were not saved.` });
    }
    const updated = merged.updated.length > 0 ? ` Now showing their ${merged.updated.join(', ')}.` : '';
    const both =
      merged.conflicting.length > 0
        ? ` You both changed ${merged.conflicting.join(', ')}: yours is shown, and saving replaces theirs.`
        : '';
    return `Someone else changed this class while you were editing it. Your changes are not saved yet.${updated}${both} Check the form, then save again.`;
  }

  #lockTime(loaded: Loaded): void {
    const { start, durationMinutes } = loaded.baseline;
    this.model.update((model) => ({ ...model, start: { ...start }, durationMinutes }));
    this.loaded.set({ ...loaded, timeLocked: true });
  }

  #close(reason: string): void {
    const loaded = this.loaded();
    if (loaded) this.loaded.set({ ...loaded, closed: reason });
  }

  /** Nothing can be changed any more: shows the class as it is, not the entries that were refused. */
  async #showAsItIs(id: string, reason: string): Promise<void> {
    const read = await this.#store.read(id).catch(() => null);
    if (this.#left) return;
    if (read) this.model.set(toClassModel(read.item));
    this.#close(reason);
    this.problem.set({ message: `${reason} Your changes were not saved.` });
  }

  #fieldErrors(error: ApiError, fields: FieldTree<ClassFormModel>) {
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
}

function closedReason(item: StaffClass): string | null {
  if (item.status === 'CANCELLED') return CANCELLED;
  return item.started ? STARTED : null;
}
