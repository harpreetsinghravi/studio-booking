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
import { AppTitleStrategy } from '../../core/layout/app-title-strategy';
import { Notifier } from '../../core/notifications/notifier';
import { UnsavedPage, UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { ErrorSummary, ErrorSummaryItem } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { formatDurationInWords, formatPrice } from '../../shared/util/class-format';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { formatStudioDate, keepTogether, studioInstant } from '../../shared/util/studio-date';
import { Attempts, ClassEditorStore, SimilarClass } from './class-editor-store';
import {
  ClassFormModel,
  DURATIONS,
  EMPTY_CLASS,
  FIELD_LABELS,
  FieldKey,
  StaleMerge,
  classSchema,
  mergeStale,
  sameClass,
  toClassInput,
  toClassModel,
} from './class-form-model';
import { ClassListPlace } from './class-list-place';
import { AppIcon } from '../../shared/ui/icon/app-icon';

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
/** The words of AC-12.3, which the server says too. */
export const TIME_LOCKED = 'People are booked on this class. Cancel it and create a new one to change the time.';
const STARTED = 'This class has started and can’t be edited.';
const CANCELLED = 'This class has been cancelled and can’t be edited.';
const BUSY = 'This class was busy, so your changes weren’t saved. Your entries are still here: try again in a moment.';
/** After a save without an answer, a later refusal doesn't say that nothing was saved. */
const outcomeWords = (unsure: boolean) =>
  unsure ? 'We’re not sure whether your changes were saved.' : 'Your changes were not saved.';
const STALE = 'Someone else changed this class while you were editing. Your changes aren’t saved yet.';
const OWN_SAVE = 'Your earlier save did go through. Your later changes aren’t saved yet. Save again to keep them.';
const UPDATED = 'This class was updated while you were editing. Your changes aren’t saved yet.';
const LEADS: Record<StaleMerge['cause'], string> = { own: OWN_SAVE, other: STALE, unseen: UPDATED };
const PUT_BACK = 'The time and length were put back.';
/** The control that each field of the form is known by. */
const CONTROL_IDS: Record<FieldKey, string> = {
  title: 'class-title',
  description: 'class-description',
  start: 'class-date',
  durationMinutes: 'class-duration',
  teacherId: 'class-teacher',
  capacity: 'class-capacity',
  price: 'class-price',
};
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
  readonly unconfirmed: ClassFormModel[];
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
    AppIcon,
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
  readonly #place = inject(ClassListPlace);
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

  /** Read while the navigation to this form is under way: it is gone afterwards. */
  readonly #fromList = /^\/office\/classes([?#]|$)/.test(
    this.#router.currentNavigation()?.previousNavigation?.finalUrl?.toString() ?? '',
  );
  protected readonly editId = this.#editId;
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
  /**
   * What stopped an edit from being saved, where no form error can say it: a disabled form holds none, and after a
   * stale save the list of what changed stays while the form is gone over.
   */
  protected readonly problems = signal<readonly ErrorSummaryItem[]>([]);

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
  /**
   * Edits that were sent and never answered for: any of them may be what a later 412 ran into. Emptied once a save is
   * confirmed or a 412 has been dealt with; kept with the entries over a session end.
   */
  #unconfirmed: ClassFormModel[] = this.#kept?.unconfirmed ?? [];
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
    const problems = this.problems();
    const fields = this.classForm;
    if (!this.submitAttempted()) return problems;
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
    // So does the server's "8 people are booked" (SCR-12, D9).
    const booked = fields
      .capacity()
      .errors()
      .filter((error) => error.kind === 'capacity')
      .map((error) => error.message);
    const all = items.map((item) =>
      booked.includes(item.message) ? { ...item, message: `Capacity: ${item.message}` } : this.#forSummary(item, clock),
    );
    return [...problems, ...all];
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
    effect(() => {
      if (this.closed()) untracked(() => this.#injector.get(AppTitleStrategy).setOfficeTitle('Class details'));
    });
    // Once: a later read of the class never overwrites what is being typed.
    effect(() => {
      if (!sourceId || !this.source.hasValue() || this.loaded()) return;
      const item = this.source.value();
      const etag = this.source.headers()?.get('ETag') ?? '';
      untracked(() => this.#start(item, etag));
    });
    // A chosen teacher who has left is in no list any more: the choice is empty and asks to be made again.
    effect(() => {
      if (!this.ready() || !this.teachers.hasValue() || this.teachers.isLoading()) return;
      const options = this.teacherOptions();
      untracked(() => {
        const chosen = this.model().teacherId;
        // The class's own teacher stays, marked as gone (see `unlistedTeacher`).
        if (!chosen || chosen === this.loaded()?.teacherId || options.some((option) => option.id === chosen)) return;
        this.model.update((model) => ({ ...model, teacherId: '' }));
      });
    });
    const release = this.#work.register(this);
    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      release();
      // Taken away because the session ended, not left by choice: keep the entries for the next sign-in.
      if (!this.#auth.isAuthenticated() && this.unsavedChanges()) {
        this.#work.keep(this.#ownerId, {
          form: this.#formKey,
          model: this.model(),
          baseline: this.#baseline(),
          etag: this.loaded()?.etag ?? '',
          attempts: this.#store.attempts,
          unconfirmed: this.#unconfirmed,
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
    if (this.#saved || this.#discarded || !this.ready() || this.closed()) return null;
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
    const closed = this.editing ? closedReason(item) : null;
    this.loaded.set({
      title: item.title,
      teacherId: item.teacherId,
      teacherName: item.teacherName,
      baseline: closed ? current : (this.#kept?.baseline ?? fresh),
      // Entries that come back keep the version they were made against: saving them says if it has moved on.
      etag: this.#kept?.etag || etag,
      timeLocked: locked,
      closed,
    });
    if (!this.#kept) this.model.set(fresh);
    else if (closed) {
      // Entries that can't be saved any more are not shown as the class (R-4).
      this.model.set(current);
      if (!sameClass(this.#kept.model, current)) {
        this.problems.set([{ message: `${closed} Your changes were not saved.` }]);
      }
    } else if (locked)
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

  /** The tab and page of the list that was left. */
  protected readonly listParams = this.#place.params();

  /** Back to where the person came from: the list, or the class's roster (also when the form was opened directly). */
  protected cancel(): void {
    const roster = this.#editId && !this.closed() && !this.#fromList;
    if (roster) void this.#router.navigate(['/office/classes', this.#editId]);
    else void this.#router.navigate(['/office/classes'], { queryParams: this.listParams });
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
    this.problems.set([]);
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
        if (!this.#left) await this.#router.navigate(['/office/classes', id]);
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
        // An earlier request without an answer may have saved it, whatever this one was refused for.
        const refusal = this.#store.attempts.unanswered.size > 0 ? UNCONFIRMED : NOT_SAVED;
        if (this.#left) {
          this.#notifier.error(refusal);
          return undefined;
        }
        if (error.status === 400 && error.fieldErrors.length > 0) return this.#fieldErrors(error, fields);
        return { kind: 'server', message: refusal };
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
      // Raising the capacity can give seats to people waiting.
      const raised = Number(model.capacity) > Number(loaded.baseline.capacity);
      // Counted as possibly saved until the server says it was not: the answer may never come.
      const attempt = structuredClone(model);
      this.#unconfirmed.push(attempt);
      const refused = () => {
        const at = this.#unconfirmed.indexOf(attempt);
        if (at >= 0) this.#unconfirmed.splice(at, 1);
      };
      try {
        const outcome = await this.#store.update(id, toClassInput(model), loaded.etag, (current) =>
          sameClass(model, toClassModel(current)),
        );
        if (outcome.kind === 'saved') {
          this.#saved = true;
          this.#unconfirmed.length = 0;
          // The counts of the saved class (AC-30.1). Who moved up isn't claimed: seats are also booked meanwhile.
          // The longer message stays up longer.
          if (raised) this.#notifier.info(capacitySaved(outcome.item, this.#left));
          else this.#notifier.success(this.#left ? `Changes to ${loaded.title} saved.` : CHANGES_SAVED);
          if (!this.#left) await this.#router.navigate(['/office/classes', id]);
          return undefined;
        }
        refused();
        if (this.#left) {
          this.#notifier.error(
            this.#unconfirmed.length > 0
              ? `We’re not sure whether your changes to ${loaded.title} were saved. Someone else had changed the class.`
              : `${notSaved} Someone else had changed the class.`,
          );
          return undefined;
        }
        this.#merge(loaded, outcome.latest, outcome.etag);
        return undefined;
      } catch (error) {
        if (error instanceof UnconfirmedChange) {
          if (this.#left)
            this.#notifier.error(`We couldn’t confirm whether your changes to ${loaded.title} were saved.`);
          return { kind: 'server', message: UPDATE_UNCONFIRMED };
        }
        if (!(error instanceof ApiError)) throw error;
        refused();
        if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
        else if (error.status === 401 || error.status === 403) return undefined;
        // An earlier save without an answer may have gone through, whatever this one was refused for.
        const unsure = this.#unconfirmed.length > 0;
        if (this.#left) {
          this.#notifier.error(
            unsure ? `We’re not sure whether your changes to ${loaded.title} were saved.` : notSaved,
          );
          return undefined;
        }
        if (error.status === 404) {
          const message = `This class has been deleted. ${outcomeWords(unsure)}`;
          this.#close(message);
          this.problems.set([{ message, link: { route: '/office/classes', text: 'Go to classes' } }]);
          return undefined;
        }
        switch (error.problem?.type.split('/').pop()) {
          case 'time-locked':
            this.#lockTime(loaded);
            return {
              kind: 'server',
              message: `${TIME_LOCKED} The time and length were put back. ${
                unsure
                  ? 'We’re not sure whether your earlier save went through.'
                  : 'Your other changes are not saved yet.'
              }`,
            };
          case 'class-started':
            await this.#showAsItIs(id, STARTED, unsure);
            return undefined;
          case 'class-cancelled':
            await this.#showAsItIs(id, CANCELLED, unsure);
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
        if (unsure) return { kind: 'server', message: UPDATE_UNCONFIRMED };
        return { kind: 'server', message: isBusy(error) ? BUSY : NOT_SAVED };
      }
    });
    if (!saved || this.problems().length > 0) this.#focusSummary();
  }

  /**
   * A 412: keeps what was typed, takes in what changed meanwhile and says which is which. What this person sent and
   * never heard about is not put down to somebody else, field by field.
   */
  #merge(loaded: Loaded, latest: StaffClass, etag: string): void {
    const theirs = toClassModel(latest);
    const earlier = this.#unconfirmed.splice(0);
    const locked = latest.timeLocked;
    const closed = closedReason(latest);
    const merged = mergeStale(loaded.baseline, this.model(), theirs, locked, earlier);
    this.loaded.set({
      title: latest.title,
      teacherId: latest.teacherId,
      teacherName: latest.teacherName,
      baseline: theirs,
      etag,
      timeLocked: locked,
      closed,
    });
    if (closed) {
      this.model.set(theirs);
      this.problems.set([{ message: `${closed} ${outcomeWords(earlier.length > 0)}` }]);
      return;
    }
    this.model.set(merged.model);
    const lead = { message: LEADS[merged.cause] };
    const putBack = merged.putBack ? [{ message: PUT_BACK }] : [];
    this.problems.set([lead, ...staleNotes(merged, latest), ...putBack]);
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
  async #showAsItIs(id: string, reason: string, unsure: boolean): Promise<void> {
    const read = await this.#store.read(id).catch(() => null);
    if (this.#left) return;
    if (read) this.model.set(toClassModel(read.item));
    this.#close(reason);
    this.problems.set([{ message: `${reason} ${outcomeWords(unsure)}` }]);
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

/** SCR-12, with the class's name once the person is on another page. */
function capacitySaved(item: StaffClass, named: boolean): string {
  const lead = named ? `Capacity of ${item.title} saved.` : 'Capacity saved.';
  return `${lead} ${item.confirmedCount} booked, ${item.waitingCount} waiting.`;
}

function closedReason(item: StaffClass): string | null {
  if (item.status === 'CANCELLED') return CANCELLED;
  return item.started ? STARTED : null;
}

/** A value as a sentence gives it. */
function inWords(item: StaffClass, key: FieldKey): string {
  switch (key) {
    case 'title':
      return `“${item.title}”`;
    case 'description':
      return 'their text';
    case 'start':
      return formatStudioDate(item.startAt);
    case 'durationMinutes':
      return formatDurationInWords(item.durationMinutes);
    case 'teacherId':
      return item.teacherName;
    case 'capacity':
      return String(item.capacity);
    case 'price':
      return item.priceUsd ? formatPrice(item.priceUsd) : 'no price';
  }
}

/** One line for each field someone else changed, linked to it. */
function staleNotes(merged: StaleMerge, latest: StaffClass): ErrorSummaryItem[] {
  const note = (key: FieldKey, text: string) => ({
    targetId: CONTROL_IDS[key],
    message: `${FIELD_LABELS[key]}: ${text}`,
  });
  return [
    ...merged.conflicting.map((key) => {
      // A description is too long to repeat.
      const theirs = key === 'description' ? '' : ` Theirs is ${inWords(latest, key)}.`;
      return note(key, `you both changed it.${theirs} Saving replaces it with yours.`);
    }),
    ...merged.updated.map((key) => note(key, `now ${inWords(latest, key)}, their change.`)),
    ...merged.sentEarlier.map((key) =>
      note(key, `now ${inWords(latest, key)}, as you sent earlier. Saving replaces it with what the form shows.`),
    ),
    ...merged.notHeld.map((key) =>
      note(
        key,
        `you sent something else earlier, but the class has ${inWords(latest, key)} now. Saving applies what the form shows.`,
      ),
    ),
  ];
}
