import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { AuthStore } from '../auth/auth-store';
import { injectResend } from '../auth/resend-confirmation';

/**
 * The reminder under the header for a customer who has not confirmed their email address, with a new link on request
 * (navigation.md §2, AC-18.3). Put away by the shell on the confirm-email page, which says it all itself.
 */
@Component({
  selector: 'app-confirm-banner',
  imports: [MatButtonModule],
  host: {
    '(focusin)': 'hadFocus = true',
    // A control that is removed reports no next one; the flag then stays and says where focus was.
    '(focusout)': 'left($event)',
  },
  template: `
    @if (show()) {
      <section class="banner" aria-label="Email confirmation">
        <div class="wrap">
          <p class="text"><strong>Confirm your email address.</strong></p>
          <p class="text">You’ll need to before you can book, once online booking opens.</p>
          <button matButton="outlined" type="button" [disabled]="sending()" disabledInteractive (click)="send()">
            {{ sending() ? 'Sending…' : 'Send the link again' }}
          </button>
          <p class="result" role="status">{{ result() }}</p>
        </div>
      </section>
    }
  `,
  styleUrl: './confirm-banner.scss',
})
export class ConfirmBanner {
  readonly #auth = inject(AuthStore);
  readonly #resend = injectResend();
  readonly #announcer = inject(LiveAnnouncer);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly show = this.#auth.isUnconfirmed;
  readonly #userId = computed(() => this.#auth.user()?.id ?? null);
  /** Both belong to the person who asked: whoever signs in next starts clean. */
  protected readonly sending = linkedSignal({ source: this.#userId, computation: () => false });
  protected readonly result = linkedSignal({ source: this.#userId, computation: () => '' });

  protected hadFocus = false;
  readonly #shown = signal(false);

  constructor() {
    const injector = inject(Injector);
    // Confirmed (here or in another tab): the reminder goes, and focus that was in it moves to the page's heading.
    effect(() => {
      const show = this.show();
      const was = this.#shown();
      if (show === was) return;
      this.#shown.set(show);
      if (show || !this.hadFocus) return;
      this.hadFocus = false;
      afterNextRender(
        () => {
          const active = this.#document.activeElement;
          if (active && active !== this.#document.body && !this.#host.nativeElement.contains(active)) return;
          this.#document.querySelector<HTMLElement>('main h1')?.focus();
        },
        { injector },
      );
    });
  }

  protected left(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.#host.nativeElement.contains(next)) this.hadFocus = false;
  }

  protected async send(): Promise<void> {
    if (this.sending()) return;
    const user = this.#auth.user();
    this.sending.set(true);
    this.result.set('');
    const outcome = await this.#resend();
    // Signed out, or somebody else, meanwhile: the answer is not theirs.
    if (user && this.#auth.user() && this.#auth.user()?.id !== user.id) return;
    this.sending.set(false);
    if (outcome.kind === 'sent') this.result.set(`We’ve sent a new link to ${user?.email}. It works for 24 hours.`);
    else if (outcome.kind === 'failed') this.result.set(outcome.message);
    else if (outcome.kind === 'confirmed') void this.#announcer.announce('Your email is already confirmed.', 'polite');
  }
}
