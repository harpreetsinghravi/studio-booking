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
import { Router } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ClosureResult } from '../../core/auth/closure-result';
import { StudioStore } from '../../core/studio/studio-store';
import { type UnsavedPage, UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { AccountDetails } from './account-details';
import { CloseAccount } from './close-account';
import { MyAccountStore } from './my-account-store';
import { YourData } from './your-data';

interface Section {
  readonly id: string;
  readonly title: string;
}

/** SCR-09 My account: details, data download and closing the account (US-25, US-36, US-37). */
@Component({
  selector: 'app-my-account-page',
  imports: [AccountDetails, YourData, CloseAccount, ErrorState, SlowNotice],
  providers: [MyAccountStore],
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
  templateUrl: './my-account-page.html',
  styleUrl: './my-account-page.scss',
})
export class MyAccountPage implements UnsavedPage {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  readonly #router = inject(Router);
  readonly #closure = inject(ClosureResult);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly account = inject(MyAccountStore).open(this.auth);
  protected readonly view = this.account.view;
  /** The forms are made anew for each account and load: nothing typed outlives either. */
  protected readonly forms = computed(() => [this.account.generation()]);
  /** Said once what it speaks of has been read, or couldn't be. */
  protected readonly notice = computed(() => (this.view().status === 'loading' ? null : this.account.switched()));
  private readonly details = viewChild(AccountDetails);
  private readonly noticeBox = viewChild<ElementRef<HTMLElement>>('noticeBox');

  protected readonly sections: readonly Section[] = [
    { id: 'your-details', title: 'Your details' },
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
        // After closing, the page that says so is on its way (injectLeaveClosedAccount).
        if (this.#closure.outcome()) return;
        if (!user) void this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/account' } });
        else if (user.role !== 'CUSTOMER') {
          void this.#router.navigateByUrl(this.auth.isStaff() ? '/office/forbidden' : '/forbidden', {
            skipLocationChange: true,
          });
        }
      });
    });
    effect(() => {
      if (this.notice()) {
        untracked(() => afterNextRender(() => this.noticeBox()?.nativeElement.focus(), { injector: this.#injector }));
      }
    });
  }

  unsavedChanges(): string | null {
    return this.details()?.unsavedChanges() ?? null;
  }

  discard(): void {
    this.details()?.discard();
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
}
