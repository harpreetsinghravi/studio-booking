import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { injectResend } from '../../core/auth/resend-confirmation';
import { ReturnClass } from '../../core/auth/return-class';
import { StudioStore } from '../../core/studio/studio-store';
import { type Confirmation, ConfirmEmailStore } from './confirm-email-store';

const HEADINGS: Record<Confirmation, string> = {
  checking: 'Confirm your email',
  confirmed: 'Your email is confirmed',
  already: 'Your email is already confirmed',
  'email-changed': 'Your new email address is confirmed',
  expired: 'This link has expired',
  superseded: 'This link no longer works',
  used: 'This link no longer works',
  invalid: 'We can’t use this link',
  staff: 'This link is for a customer account',
  'too-many': 'We couldn’t check your link',
  unavailable: 'We couldn’t check your link',
};

const BODIES: Partial<Record<Confirmation, string>> = {
  confirmed: 'Online booking isn’t open yet. When it opens, you’ll be able to book classes.',
  already: 'Nothing more to do.',
  'email-changed': 'Sign in with your new email address from now on.',
  expired: 'Confirmation links work for 24 hours.',
  superseded: 'You asked for a newer link. Use the latest email we sent.',
  used: 'It can only be used once.',
  invalid: 'It may be incomplete. Open the link in the email again, or ask for a new one.',
  unavailable: 'Try again.',
  staff: 'You’re signed in with a staff account. Sign out, then open the link in the email again.',
};

/** SCR-05 confirm email (US-16), for whoever holds the emailed link. */
@Component({
  selector: 'app-confirm-email-page',
  imports: [RouterLink, MatButtonModule],
  providers: [ConfirmEmailStore],
  templateUrl: './confirm-email-page.html',
  styleUrls: ['./auth-card.scss', './confirm-email-page.scss'],
})
export class ConfirmEmailPage {
  readonly #store = inject(ConfirmEmailStore);
  readonly #resend = injectResend();
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #studio = inject(StudioStore);
  readonly #title = inject(Title);
  protected readonly auth = inject(AuthStore);

  readonly #fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });
  /** The token of the latest link opened here; kept after it has left the address. */
  readonly #token = signal<string | null>(null);

  protected readonly status = this.#store.status;
  protected readonly heading = computed(() => HEADINGS[this.status()]);
  protected readonly body = computed(() =>
    this.status() === 'too-many' ? this.#store.wait() : (BODIES[this.status()] ?? ''),
  );
  /** The class the person was looking at when they signed up, if this browser remembers it. */
  protected readonly from = inject(ReturnClass).read();
  protected readonly signInQuery: Record<string, string> = this.from ? { return: this.from.path } : {};

  /** A dead link can be replaced by its holder; other cases need the session to say who asks. */
  protected readonly canResend = computed(() => {
    const status = this.status();
    if (status === 'expired' || status === 'superseded') return true;
    return (status === 'invalid' || status === 'used') && this.auth.isUnconfirmed();
  });
  protected readonly needsSignIn = computed(
    () => (this.status() === 'invalid' || this.status() === 'used') && !this.auth.isAuthenticated(),
  );
  protected readonly sending = signal(false);
  /** What asking for a new link came to. Forgotten with the link it was about. */
  protected readonly resent = linkedSignal({ source: this.#token, computation: () => '' });

  private readonly headingElement = viewChild.required<ElementRef<HTMLElement>>('headingElement');

  constructor() {
    // The page load itself, and a new link pasted into the same tab.
    effect(() => {
      const fragment = this.#fragment();
      untracked(() => this.#open(fragment));
    });
    // The title is the h1 (WCAG 2.4.2).
    effect(() => this.#title.setTitle(`${this.heading()} | ${this.#studio.name()}`));
  }

  #open(fragment: string | null): void {
    // Null without a fragment at all: the address after the token has been taken out of it, or a bare visit.
    if (fragment === null) {
      if (this.#token() === null) void this.#use('');
      return;
    }
    const token = new URLSearchParams(fragment).get('token') ?? '';
    // SCR-05: the token leaves the address (and the history) at once.
    void this.#router.navigateByUrl('/confirm-email', { replaceUrl: true });
    void this.#use(token);
  }

  async #use(token: string): Promise<void> {
    this.#token.set(token);
    await this.#store.use(token);
    // A signed-in customer's banner and pages follow what has just changed.
    const confirmed = this.status() === 'confirmed' || this.status() === 'already';
    if (confirmed && this.auth.isAuthenticated()) await this.auth.refresh();
    this.#focusHeading();
  }

  /** The pressed button goes: the heading takes the focus, now and for what comes back (WCAG 2.4.3). */
  protected async checkAgain(): Promise<void> {
    this.headingElement().nativeElement.focus();
    await this.#use(this.#token() ?? '');
  }

  protected async sendNewLink(): Promise<void> {
    if (this.sending()) return;
    const token = this.#token();
    // Only a dead link vouches for its holder; otherwise the session does.
    const status = this.status();
    const byLink = status === 'expired' || status === 'superseded';
    this.sending.set(true);
    this.resent.set('');
    const result = await this.#resend(byLink ? (token ?? undefined) : undefined);
    if (this.#destroyRef.destroyed) return;
    this.sending.set(false);
    // Another link was opened meanwhile: this answer is not about it.
    if (token !== this.#token()) return;
    switch (result.kind) {
      case 'sent': {
        const email = byLink ? null : this.auth.user()?.email;
        this.resent.set(
          email
            ? `We’ve sent a new link to ${email}. It works for 24 hours.`
            : 'We’ve sent a new link to the address the old one went to. It works for 24 hours.',
        );
        break;
      }
      case 'failed':
        this.resent.set(result.message);
        break;
      case 'confirmed':
        await this.#store.use(token);
        this.#focusHeading();
        break;
    }
  }

  #focusHeading(): void {
    if (this.#destroyRef.destroyed) return;
    afterNextRender(() => this.headingElement().nativeElement.focus(), { injector: this.#injector });
  }
}
