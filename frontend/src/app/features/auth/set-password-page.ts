import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormField, form, required, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { injectSignOut } from '../../core/layout/sign-out';
import { ShellState } from '../../core/layout/shell-state';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { telHref } from '../../shared/util/tel-href';
import { textLength } from '../../shared/util/text-length';
import { LinkStatus, SetPasswordStore } from './set-password-store';

const MIN = 15;
const MAX = 64;
const COMMON = 'That password is too common. Try a few unrelated words.';

const HEADINGS: Readonly<Partial<Record<LinkStatus, string>>> = {
  EXPIRED: 'This link has expired',
  USED: 'This link no longer works',
  SUPERSEDED: 'This link has been replaced',
  INVALID: 'This link isn’t valid',
  unavailable: 'We couldn’t check your link',
  'maybe-saved': 'Your password may already be changed',
};

/**
 * SCR-07 set password. The token arrives in the URL fragment (`#token=…`, C-1) so it never reaches a server log;
 * a token in the query string is ignored.
 */
@Component({
  selector: 'app-set-password-page',
  imports: [
    FormField,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    ErrorSummary,
    Field,
  ],
  templateUrl: './set-password-page.html',
  styleUrls: ['./auth-card.scss', './set-password-page.scss'],
})
export class SetPasswordPage {
  readonly #store = inject(SetPasswordStore);
  readonly #shell = inject(ShellState);
  readonly #injector = inject(Injector);
  readonly #studio = inject(StudioStore);
  readonly #submit = injectFormSubmit();
  #left = false;
  readonly #title = inject(Title);
  protected readonly auth = inject(AuthStore);
  /** Signed in as someone else: "Sign in" must end that session first, or it returns to it. */
  protected readonly signOut = injectSignOut();

  readonly #fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });
  readonly #token = computed(() => new URLSearchParams(this.#fragment() ?? '').get('token'));

  protected readonly status = this.#store.status;
  protected readonly studioPhone = computed(() => this.#studio.details()?.phone);
  protected readonly telHref = telHref;
  protected readonly isStaffLink = this.#store.isStaffLink;
  protected readonly min = MIN;
  protected readonly max = MAX;

  protected readonly heading = computed(() => {
    const status = this.status();
    if (status === 'done') return this.isStaffLink() ? 'Your account is ready' : 'Your password is changed';
    return HEADINGS[status] ?? 'Set your password';
  });

  protected readonly model = signal({ password: '', confirm: '' });
  protected readonly passwordForm = form(this.model, (path) => {
    required(path.password, { message: 'Enter a new password' });
    validate(path.password, ({ value }) =>
      value() && textLength(value()) < MIN
        ? { kind: 'min-length', message: `Use at least ${MIN} characters` }
        : textLength(value()) > MAX
          ? { kind: 'max-length', message: `Use ${MAX} characters or fewer` }
          : null,
    );
    required(path.confirm, { message: 'Enter the password again' });
    validate(path.confirm, ({ value, valueOf }) =>
      value() && value() !== valueOf(path.password) ? { kind: 'mismatch', message: 'The passwords don’t match' } : null,
    );
  });

  protected readonly submitAttempted = signal(false);
  protected readonly hidePassword = signal(true);
  protected readonly errors = new FieldErrors(this.submitAttempted);
  protected readonly passwordMatcher = this.errors.matcher(this.passwordForm.password);
  protected readonly confirmMatcher = this.errors.matcher(this.passwordForm.confirm);
  protected readonly summaryItems = computed(() =>
    this.submitAttempted()
      ? this.errors.summary(
          [
            ['set-password-new', this.passwordForm.password],
            ['set-password-confirm', this.passwordForm.confirm],
          ],
          this.passwordForm().errors(),
        )
      : [],
  );
  private readonly summary = viewChild(ErrorSummary);

  constructor() {
    // Re-check whenever the link changes (a new link pasted into the same tab).
    effect(() => {
      const token = this.#token();
      void this.#store.check(token);
    });
    // Staff links get a plain header (studio name only); customer links keep the site header.
    effect(() => this.#shell.setPlainHeader(this.#store.purpose() !== 'RESET_PASSWORD'));
    inject(DestroyRef).onDestroy(() => {
      this.#left = true;
      this.#shell.setPlainHeader(false);
    });
    // The title is the h1, whatever the link turned out to be (WCAG 2.4.2). A failed save adds "Error: " below.
    effect(() => this.#title.setTitle(`${this.heading()} | ${this.#studio.name()}`));
  }

  /** The pressed button goes: focus the heading while checking, and again for what the check found (WCAG 2.4.3). */
  protected async checkAgain(): Promise<void> {
    const checked = this.#store.check(this.#token());
    this.#focusHeading();
    await checked;
    if (!this.#left) this.#focusHeading();
  }

  #focusHeading(): void {
    afterNextRender(() => document.querySelector<HTMLElement>('main h1')?.focus(), { injector: this.#injector });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.passwordForm().submitting()) return;
    this.submitAttempted.set(true);
    const token = this.#token();
    if (!token) return;
    const saved = await this.#submit(this.model, this.passwordForm, 'Saving…', async (fields) => {
      const refusal = await this.#store.setPassword(token, fields().value().password);
      if (refusal === null) return undefined;
      if (refusal.link) return { kind: 'link', message: 'This link can no longer be used.' };
      if (refusal.fieldErrors.length > 0) {
        return refusal.fieldErrors.map((fieldError) => ({
          kind: fieldError.code,
          message: fieldError.code === 'common-password' ? COMMON : fieldError.message,
          fieldTree: fields.password,
        }));
      }
      return { kind: 'server', message: refusal.message ?? '' };
    });
    if (this.status() !== 'VALID') {
      // A reset ends every session of that account, possibly this browser's: the header must say so (AC-06.3).
      if (
        (this.status() === 'done' || this.status() === 'maybe-saved') &&
        !this.isStaffLink() &&
        this.auth.isAuthenticated()
      )
        void this.auth.refresh();
      // Saved, or the link stopped working meanwhile: the page content changed, so focus its heading.
      this.#focusHeading();
    } else if (!saved) {
      this.#title.setTitle(`Error: Set your password | ${this.#studio.name()}`);
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }
}
