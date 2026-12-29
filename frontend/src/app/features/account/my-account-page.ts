import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ClosureResult } from '../../core/auth/closure-result';
import { injectLeaveClosedAccount } from '../../core/auth/leave-closed-account';
import { CLOSED_TEXT } from '../../core/pages/account-closed-page';
import { StudioStore } from '../../core/studio/studio-store';
import { type UnsavedPage, UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { focusInView } from '../../shared/util/focus-in-view';
import { AccountDetails } from './account-details';
import { CloseAccount } from './close-account';
import { EmailSection } from './email-section';
import { PasswordSection } from './password-section';
import { MyAccountStore } from './my-account-store';
import { YourData } from './your-data';

interface Section {
  readonly id: string;
  readonly title: string;
}

/** SCR-09 My account: details, email, password, data download and closing (US-25, US-34 to US-37). */
@Component({
  selector: 'app-my-account-page',
  imports: [
    AccountDetails,
    EmailSection,
    PasswordSection,
    YourData,
    CloseAccount,
    ErrorState,
    SlowNotice,
    SystemMessage,
    MatButtonModule,
    RouterLink,
  ],
  providers: [MyAccountStore],
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
  templateUrl: './my-account-page.html',
  styleUrls: ['./switched.scss', './my-account-page.scss'],
})
export class MyAccountPage implements UnsavedPage {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  readonly #router = inject(Router);
  readonly #closure = inject(ClosureResult);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly #title = inject(Title);
  readonly #leave = injectLeaveClosedAccount();

  protected readonly account = inject(MyAccountStore).open({
    user: this.auth.user,
    isCustomer: this.auth.isCustomer,
    refresh: () => this.auth.refresh(),
    clear: () => this.auth.clear(),
    whenSessionEnds: (handler) => this.auth.whenSessionEnds(handler),
    closed: this.#leave,
  });
  protected readonly closedText = CLOSED_TEXT;
  protected readonly view = this.account.view;
  /** The forms are made anew for each account and load: nothing typed outlives either. */
  protected readonly forms = computed(() => [this.account.generation()]);
  /** Said once what it speaks of has been read, or couldn't be. */
  protected readonly notice = computed(() => (this.view().status === 'loading' ? null : this.account.switched()));
  private readonly details = viewChild(AccountDetails);
  private readonly email = viewChild(EmailSection);
  private readonly noticeBox = viewChild<ElementRef<HTMLElement>>('noticeBox');

  protected readonly sections: readonly Section[] = [
    { id: 'your-details', title: 'Your details' },
    { id: 'email-address', title: 'Email' },
    { id: 'password', title: 'Password' },
    { id: 'your-data', title: 'Your data' },
    { id: 'close-your-account', title: 'Close your account' },
  ];

  constructor() {
    const release = inject(UnsavedWork).register(this);
    inject(DestroyRef).onDestroy(release);
    // Signed in or out elsewhere: nothing of the last person stays here.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        // After closing, the page that says so is on its way (injectLeaveClosedAccount), or shown here.
        if (this.#closure.outcome() || this.account.ended()) return;
        if (!user) {
          // Signing out on this page leads to sign-in by itself.
          if (!this.auth.signedOutHere()) {
            void this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/account' } });
          }
        } else if (user.role !== 'CUSTOMER') {
          void this.#router.navigateByUrl(this.auth.isStaff() ? '/office/forbidden' : '/forbidden', {
            skipLocationChange: true,
          });
        }
      });
    });
    effect(() => {
      if (this.notice()) {
        untracked(() =>
          this.#afterRender(() => {
            const box = this.noticeBox()?.nativeElement;
            if (box) focusInView(box);
          }),
        );
      }
    });
    // Where the closed page can't be opened, this is it: its title and focus too. A navigation replaces both.
    effect(() => {
      const outcome = this.account.ended();
      if (!outcome) return;
      untracked(() => {
        this.#title.setTitle(`${CLOSED_TEXT[outcome].title} | ${this.studio.name()}`);
        this.#afterRender(() => {
          const heading = this.#host.nativeElement.querySelector<HTMLElement>('h1');
          if (heading) focusInView(heading);
        });
      });
    });
  }

  unsavedChanges(): string | null {
    return this.details()?.unsavedChanges() ?? this.email()?.unsavedChanges() ?? null;
  }

  discard(): void {
    this.details()?.discard();
    this.email()?.discard();
  }

  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsavedChanges()) event.preventDefault();
  }

  protected goTo(event: MouseEvent, id: string): void {
    // A modified click opens the address elsewhere, as for any link.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const heading = this.#host.nativeElement.querySelector<HTMLElement>(`#${id}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'start' });
  }

  protected async retry(): Promise<void> {
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    await this.account.retry();
  }

  #afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.#injector });
  }
}
