import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, type ValidationError, form, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import type { MyProfile } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { AppIcon } from '../../shared/ui/icon/app-icon';
import { Outcome } from '../../shared/ui/outcome/outcome';
import { type ErrorSummaryItem, FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { textLength } from '../../shared/util/text-length';
import type { MyAccount, SaveResult } from './my-account-store';

const PHONE = /^[0-9 +()-]{7,20}$/;

export const DETAILS_MESSAGES = {
  name: 'Enter your name',
  nameLength: 'Use 100 characters or fewer',
  phone: 'Enter a phone number, for example 555-0142',
  busy: 'The system is busy, so your details weren’t saved. Try again in a moment.',
  failed: 'We couldn’t save your details. Nothing was changed. Try again in a moment.',
} as const;

interface Model {
  name: string;
  phone: string;
}

const toModel = (profile: MyProfile | undefined): Model => ({
  name: profile?.name ?? '',
  phone: profile?.phone ?? '',
});

/** "Your details": name and phone (US-25). The email address is shown; changing it comes later (4b). */
@Component({
  selector: 'app-account-details',
  imports: [
    FormField,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressBarModule,
    MatIconModule,
    AppIcon,
    EmailText,
    ErrorSummary,
    Field,
    Outcome,
  ],
  templateUrl: './account-details.html',
  styleUrl: './account-section.scss',
})
export class AccountDetails implements OnInit {
  readonly account = input.required<MyAccount>();

  readonly #auth = inject(AuthStore);
  readonly #injector = inject(Injector);
  readonly #submit = injectFormSubmit();
  #left = false;
  #discarded = false;

  protected readonly profile = computed(() => this.account().view().loaded?.profile);
  /** Filled from the account the form is made for (ngOnInit); what is saved meanwhile is put in by `save`. */
  protected readonly model = signal<Model>({ name: '', phone: '' });
  protected readonly detailsForm = form(this.model, (path) => {
    validate(path.name, ({ value }) => {
      const name = value().trim();
      if (!name) return { kind: 'required', message: DETAILS_MESSAGES.name };
      return textLength(name) > 100 ? { kind: 'max-length', message: DETAILS_MESSAGES.nameLength } : null;
    });
    validate(path.phone, ({ value }) => {
      const phone = value().trim();
      return phone && !PHONE.test(phone) ? { kind: 'pattern', message: DETAILS_MESSAGES.phone } : null;
    });
  });

  protected readonly submitAttempted = signal(false);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly matchers = {
    name: this.errors.matcher(this.detailsForm.name),
    phone: this.errors.matcher(this.detailsForm.phone),
  };
  /** What the last save came to; gone as soon as something is typed. */
  protected readonly result = signal<SaveResult | null>(null);
  protected readonly summaryItems = computed((): readonly ErrorSummaryItem[] => {
    const kind = this.result()?.kind;
    if (kind === 'busy' || kind === 'failed') return [{ message: DETAILS_MESSAGES[kind] }];
    if (!this.submitAttempted()) return [];
    return this.errors.summary(
      [
        ['account-name', this.detailsForm.name],
        ['account-phone', this.detailsForm.phone],
      ],
      this.detailsForm().errors(),
    );
  });
  protected readonly status = computed(() => {
    const result = this.result();
    if (result?.kind !== 'saved' && result?.kind !== 'already') return '';
    let said = 'Your saved details are already as you typed them.';
    if (result.kind === 'saved') {
      said = result.checked ? 'Details saved. No answer came back at first, so we checked.' : 'Details saved.';
    }
    // Typed while it was being saved: it is still in the fields, and not saved.
    return this.unsavedChanges() ? `${said} What you typed since isn’t saved yet.` : said;
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly outcome = viewChild(Outcome);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
  }

  ngOnInit(): void {
    this.model.set(toModel(this.profile()));
  }

  /** What would be lost by leaving. */
  unsavedChanges(): string | null {
    const profile = this.profile();
    if (this.#discarded || !profile) return null;
    const { name, phone } = this.model();
    const saved = toModel(profile);
    return name.trim() === saved.name && phone.trim() === saved.phone ? null : 'your changes to your details';
  }

  discard(): void {
    this.#discarded = true;
  }

  protected edited(): void {
    this.result.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const loaded = this.account().view().loaded;
    if (!loaded || this.detailsForm().submitting()) return;
    this.submitAttempted.set(true);
    this.result.set(null);
    this.account().settle();
    let result: SaveResult | undefined;
    let sent = { name: '', phone: '' };
    const accepted = await this.#submit(this.model, this.detailsForm, 'Saving your details…', async (fields) => {
      const value = fields().value();
      const request = { name: value.name.trim(), phone: value.phone.trim() || null };
      sent = { name: request.name, phone: request.phone ?? '' };
      result = await this.account().save(request, loaded);
      if (result.kind !== 'fields') return undefined;
      const targets = { name: fields.name, phone: fields.phone };
      return result.errors.map((error): ValidationError.WithOptionalFieldTree => ({
        kind: error.code,
        message: error.message,
        fieldTree: targets[error.field as keyof typeof targets] ?? fields,
      }));
    });
    if (this.#left || result?.kind === 'gone') return;
    if (!accepted || !result) {
      this.#afterRender(() => this.summary()?.focus());
      return;
    }
    this.submitAttempted.set(false);
    this.result.set(result);
    switch (result.kind) {
      case 'saved':
      case 'already':
        this.#takeSaved(sent, toModel(this.profile()));
        // The header names the person.
        void this.#auth.refresh();
        return;
      case 'changed': {
        this.#takeSaved(toModel(result.previous), toModel(result.current));
        this.#afterRender(() => this.outcome()?.focus());
        return;
      }
      case 'unsure':
        this.#afterRender(() => this.outcome()?.focus());
        return;
      default:
        this.#afterRender(() => this.summary()?.focus());
    }
  }

  protected useSaved(): void {
    this.model.set(toModel(this.profile()));
    this.submitAttempted.set(false);
    this.result.set(null);
    this.#afterRender(() => this.nameInput()?.nativeElement.focus());
  }

  /** What the person didn't touch since `was` takes the value of `now`; what they changed stays as typed. */
  #takeSaved(was: Model, now: Model): void {
    this.model.update(({ name, phone }) => ({
      name: name.trim() === was.name ? now.name : name,
      phone: phone.trim() === was.phone ? now.phone : phone,
    }));
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}
