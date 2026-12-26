import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ReturnClass } from '../../core/auth/return-class';
import { injectSignOut } from '../../core/layout/sign-out';
import { ShellState } from '../../core/layout/shell-state';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { Field } from '../../shared/ui/field/field';
import { FieldErrors } from '../../shared/util/field-errors';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { telHref } from '../../shared/util/tel-href';
import { textLength } from '../../shared/util/text-length';
import { LINK_REQUESTED, LinkStatus, SetPasswordStore } from './set-password-store';
import { AppIcon } from '../../shared/ui/icon/app-icon';

const MIN = 15;
const MAX = 64;
const COMMON = 'That password is too common. Try a few unrelated words.';

const HEADINGS: Readonly<Partial<Record<LinkStatus, string>>> = {
  EXPIRED: 'This link has expired',
  USED: 'This link no longer works',
  SUPERSEDED: 'This link has been replaced',
  INVALID: 'This link isn’t valid',
  unavailable: 'We couldn’t check your link',
  'no-link': 'Open the link in your email again',
  'maybe-saved': 'Your password may already be changed',
};

/**
 * SCR-07 set password, for sign-up, reset and staff invitation links. The token arrives in the URL fragment
 * (`#token=…`, C-1) so it never reaches a server log, and leaves the address at once; a token in the query string is
 * ignored. Opening a link only checks it: nothing changes until the form or a button is used (mail scanners open
 * links too).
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
    AppIcon,
    MatProgressBarModule,
    ErrorSummary,
    Field,
  ],
  providers: [SetPasswordStore],
  templateUrl: './set-password-page.html',
  styleUrls: ['./auth-card.scss', './set-password-page.scss'],
})
export class SetPasswordPage {
  readonly #store = inject(SetPasswordStore);
  readonly #shell = inject(ShellState);
  readonly #injector = inject(Injector);
  readonly #studio = inject(StudioStore);
  readonly #submit = injectFormSubmit();
  readonly #destroyRef = inject(DestroyRef);
  readonly #router = inject(Router);
  readonly #title = inject(Title);
  protected readonly auth = inject(AuthStore);
  /** Signed in as someone else: "Sign in" must end that session first, or it returns to it. */
  protected readonly signOut = injectSignOut();

  readonly #fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });
  /** The token of the latest link opened here, kept after it has left the address. Undefined until the first. */
  readonly #token = signal<string | null | undefined>(undefined);
  /** The class the person was looking at when they signed up, if this browser remembers it (FR-19). */
  readonly #from = inject(ReturnClass).read();
  protected readonly signInQuery = computed((): Record<string, string> =>
    this.isSignUpLink() && this.#from ? { return: this.#from.path } : {},
  );

  protected readonly status = this.#store.status;
  protected readonly studioPhone = computed(() => this.#studio.details()?.phone);
  protected readonly studioName = this.#studio.name;
  protected readonly telHref = telHref;
  protected readonly isStaffLink = this.#store.isStaffLink;
  protected readonly isSignUpLink = this.#store.isSignUpLink;
  protected readonly email = this.#store.email;
  protected readonly min = MIN;
  protected readonly max = MAX;

  protected readonly heading = computed(() => {
    const status = this.status();
    const firstPassword = this.isStaffLink() || this.isSignUpLink();
    if (status === 'done') return firstPassword ? 'Your account is ready' : 'Your password is changed';
    if (status === 'USED' && this.isSignUpLink()) return 'Your account is ready';
    if (status === 'maybe-saved' && firstPassword) return 'Your password may already be set';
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
  private readonly headingElement = viewChild.required<ElementRef<HTMLElement>>('headingElement');
  protected readonly sending = signal(false);
  /** What asking for a new link came to. */
  protected readonly resent = signal('');
  protected readonly resendFailed = computed(() => this.resent() !== '' && this.resent() !== LINK_REQUESTED);

  constructor() {
    // The page load itself, and a new link pasted into the same tab.
    effect(() => {
      const fragment = this.#fragment();
      untracked(() => this.#open(fragment));
    });
    // Staff links get a plain header (studio name only); customers keep the site header.
    effect(() => {
      const purpose = this.#store.purpose();
      this.#shell.setPlainHeader(purpose !== 'RESET_PASSWORD' && purpose !== 'CONFIRM_EMAIL');
    });
    this.#destroyRef.onDestroy(() => this.#shell.setPlainHeader(false));
    // The title is the h1, whatever the link turned out to be (WCAG 2.4.2). A failed save adds "Error: " below.
    // Read the fragment too: taking the token out of the address sets the route's own title again.
    effect(() => {
      this.#fragment();
      this.#title.setTitle(`${this.heading()} | ${this.#studio.name()}`);
    });
  }

  #open(fragment: string | null): void {
    // Without a fragment: the address after the token has been taken out of it, or a visit without a link.
    if (fragment === null) {
      if (this.#token() === undefined) void this.#use(null);
      return;
    }
    // A fragment without a token is a link that was cut off: empty, not missing.
    const token = new URLSearchParams(fragment).get('token') ?? '';
    void this.#router.navigateByUrl('/set-password', { replaceUrl: true });
    void this.#use(token);
  }

  async #use(token: string | null): Promise<void> {
    const another = this.#token() !== undefined;
    this.#token.set(token);
    this.model.set({ password: '', confirm: '' });
    this.submitAttempted.set(false);
    this.sending.set(false);
    this.resent.set('');
    if (token === null) this.#store.withoutLink();
    else await this.#store.check(token);
    // What the check found is said by the heading. On the first visit the page load keeps the focus where it is.
    if (!this.#destroyRef.destroyed && (another || token !== null)) this.#focusHeading();
  }

  /** The pressed button goes: focus the heading while checking, and again for what the check found (WCAG 2.4.3). */
  protected async checkAgain(): Promise<void> {
    this.headingElement().nativeElement.focus();
    await this.#use(this.#token() ?? null);
  }

  protected async sendNewLink(): Promise<void> {
    const token = this.#token();
    if (!token || this.sending()) return;
    this.sending.set(true);
    // Cleared first, so that the same words are announced a second time.
    this.resent.set('');
    const result = await this.#store.sendNewLink(token);
    // Left, or another link opened meanwhile: the answer is not about what is shown.
    if (this.#destroyRef.destroyed || token !== this.#token()) return;
    this.sending.set(false);
    this.resent.set(result);
  }

  #focusHeading(): void {
    afterNextRender(() => this.headingElement().nativeElement.focus(), { injector: this.#injector });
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
    const status = this.status();
    // A reset ends every session of that account, possibly this browser's: the header must say so (AC-06.3).
    if ((status === 'done' || status === 'maybe-saved') && !this.isStaffLink() && this.auth.isAuthenticated())
      void this.auth.refresh();
    if (this.#destroyRef.destroyed || token !== this.#token()) return;
    if (status !== 'VALID') {
      // Saved, or the link stopped working meanwhile: the page content changed, so focus its heading.
      this.#focusHeading();
    } else if (!saved) {
      this.#title.setTitle(`Error: Set your password | ${this.#studio.name()}`);
      afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
    }
  }
}
