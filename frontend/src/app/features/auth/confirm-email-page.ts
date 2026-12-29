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
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { injectSignOut } from '../../core/layout/sign-out';
import { StudioStore } from '../../core/studio/studio-store';
import { type ConfirmStatus, ConfirmEmailStore } from './confirm-email-store';

const HEADINGS: Readonly<Record<ConfirmStatus, string>> = {
  idle: 'Confirm your new email address',
  checking: 'Confirm your new email address',
  ready: 'Confirm your new email address',
  confirmed: 'Your new email address is confirmed',
  expired: 'This link has expired',
  used: 'This link has already been used',
  replaced: 'This link no longer works',
  taken: 'This email address is already in use',
  invalid: 'We can’t use this link',
  unchecked: 'We couldn’t check your link',
  unsure: 'We’re not sure your new address was confirmed',
  'no-link': 'Open the link in your email again',
};

/** The states that end here: the way on is the account, or signing in. */
const ENDED: readonly ConfirmStatus[] = ['confirmed', 'expired', 'used', 'replaced', 'taken', 'invalid', 'no-link'];

/**
 * SCR-05, the page of an email-change link. Opening it only checks the link; only the button uses it. The token arrives
 * in the fragment, which is never sent to a server or a `Referer`, and leaves the address at once; it is not put in the
 * title, the storage or any message.
 */
@Component({
  selector: 'app-confirm-email-page',
  imports: [RouterLink, MatButtonModule, MatProgressBarModule],
  providers: [ConfirmEmailStore],
  templateUrl: './confirm-email-page.html',
  styleUrls: ['./auth-card.scss', './confirm-email-page.scss'],
})
export class ConfirmEmailPage {
  readonly #store = inject(ConfirmEmailStore);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #router = inject(Router);
  readonly #title = inject(Title);
  readonly #studio = inject(StudioStore);
  protected readonly auth = inject(AuthStore);
  protected readonly signOut = injectSignOut();

  readonly #fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });
  /** The token of the latest link opened here. Undefined until the first. */
  readonly #token = signal<string | null | undefined>(undefined);

  protected readonly status = this.#store.status;
  protected readonly problem = this.#store.problem;
  protected readonly heading = computed(() => HEADINGS[this.status()]);
  protected readonly ended = computed(() => ENDED.includes(this.status()));
  protected readonly sending = signal(false);
  private readonly headingElement = viewChild.required<ElementRef<HTMLElement>>('headingElement');

  constructor() {
    // The page load itself, and a new link pasted into the same tab.
    effect(() => {
      const fragment = this.#fragment();
      untracked(() => this.#open(fragment));
    });
    // The title is the h1 (WCAG 2.4.2). The fragment is read too: taking it out of the address sets the route's own.
    effect(() => {
      this.#fragment();
      this.#title.setTitle(`${this.heading()} | ${this.#studio.name()}`);
    });
  }

  #open(fragment: string | null): void {
    // Without a fragment: the address after the token has left it, a reload, Back, or a visit without a link.
    if (fragment === null) {
      if (this.#token() === undefined) {
        this.#token.set(null);
        this.#store.withoutLink();
      }
      return;
    }
    const token = new URLSearchParams(fragment).get('token') ?? '';
    void this.#router.navigateByUrl('/confirm-email', { replaceUrl: true });
    this.#token.set(token);
    this.sending.set(false);
    void this.#store.check(token).then(() => this.#focusHeading());
  }

  /** The pressed button goes: the heading takes the focus while checking, and again for what was found. */
  protected async checkAgain(): Promise<void> {
    const token = this.#token();
    if (!token) return;
    this.headingElement().nativeElement.focus();
    await this.#store.check(token);
    this.#focusHeading();
  }

  protected async confirm(): Promise<void> {
    const token = this.#token();
    if (!token || this.sending()) return;
    this.sending.set(true);
    await this.#store.confirm(token);
    if (this.#destroyRef.destroyed || token !== this.#token()) return;
    this.sending.set(false);
    // Changed, or possibly: the header names who is signed in, and the session may be another by now.
    if (this.status() === 'confirmed' || this.status() === 'unsure') void this.auth.refresh();
    if (this.status() !== 'ready') this.#focusHeading();
  }

  #focusHeading(): void {
    if (this.#destroyRef.destroyed) return;
    afterNextRender(() => this.headingElement().nativeElement.focus(), { injector: this.#injector });
  }
}
