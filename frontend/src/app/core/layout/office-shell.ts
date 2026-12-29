import { BreakpointObserver } from '@angular/cdk/layout';
import {
  Component,
  DOCUMENT,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { focusHeadingOnNavigation } from './focus-heading-on-navigation';
import { OFFICE_NAV } from './nav-items';
import { injectSignOut } from './sign-out';
import { skipToMain } from './skip-to-main';
import { AppIcon } from '../../shared/ui/icon/app-icon';

/** Handset (navigation.md §2): below 860px the side navigation becomes a drawer. */
const HANDSET = '(max-width: 859.98px)';

const ROLE_LABEL = { ADMIN: 'Admin', TEACHER: 'Teacher', CUSTOMER: 'Customer' } as const;

/** G2: back-office shell. Toolbar, side navigation (drawer on handsets), main. */
@Component({
  selector: 'app-office-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatListModule,
    MatIconModule,
    AppIcon,
    MatButtonModule,
  ],
  templateUrl: './office-shell.html',
  styleUrl: './office-shell.scss',
})
export class OfficeShell {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  protected readonly skipToMain = skipToMain;

  protected readonly isHandset = toSignal(
    inject(BreakpointObserver)
      .observe(HANDSET)
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );
  /** Nobody can be named: no name and no way to another page, only Sign out. */
  protected readonly unread = this.auth.identityUnread;
  /** Open by default on larger screens; resets whenever the size class changes, or what it holds is taken away. */
  protected readonly navOpen = linkedSignal(() => {
    const unread = this.unread();
    return !this.isHandset() && !unread;
  });
  protected readonly groups = computed(() =>
    OFFICE_NAV.filter((group) => !group.role || this.auth.hasRole(group.role)),
  );
  protected readonly identity = computed(() => {
    const user = this.auth.user();
    return user && !this.unread() ? `${user.name}, ${ROLE_LABEL[user.role]}` : '';
  });
  /** DI-04: Sign out is in the toolbar and in the handset drawer. */
  protected readonly signOut = injectSignOut();

  readonly #document = inject(DOCUMENT);
  private readonly menuButton = viewChild<unknown, ElementRef<HTMLElement>>('menuButton', { read: ElementRef });
  private readonly drawer = viewChild<unknown, ElementRef<HTMLElement>>('drawer', { read: ElementRef });

  constructor() {
    focusHeadingOnNavigation();
    this.#leaveForProfileWhenUnread();
  }

  /**
   * Found out after the person had gone on to another page, or while it was still on its way (past its guard, its code
   * not yet loaded): that page was opened for them, and would now change things as somebody else. As where the session
   * is found to be another's (session-return), it is left and nothing kept.
   */
  #leaveForProfileWhenUnread(): void {
    const router = inject(Router);
    const work = inject(UnsavedWork);
    const dialog = inject(MatDialog);
    const leave = (): void => {
      if (!this.unread() || router.url.startsWith('/office/profile')) return;
      work.page?.discard();
      dialog.closeAll();
      void router.navigateByUrl('/office/profile');
    };
    effect(() => {
      this.unread();
      untracked(leave);
    });
    router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(leave);
  }

  /** The drawer closes after any choice, including the current page (which starts no navigation). */
  protected closeDrawer(): void {
    if (this.isHandset()) this.navOpen.set(false);
  }

  /**
   * Material's own focus return is not reliable: with reduced motion it can note an element inside the drawer as the
   * opener, and focus is then lost. Focus that has moved on elsewhere (the next page's heading) is left there.
   */
  protected returnFocusToMenu(): void {
    const focused = this.#document.activeElement;
    if (focused === this.#document.body || this.drawer()?.nativeElement.contains(focused)) {
      this.menuButton()?.nativeElement.focus();
    }
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
  }
}
