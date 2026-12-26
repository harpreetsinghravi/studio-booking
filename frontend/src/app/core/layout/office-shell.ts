import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, DOCUMENT, ElementRef, computed, inject, linkedSignal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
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
  /** Open by default on larger screens; resets whenever the size class changes. */
  protected readonly navOpen = linkedSignal(() => !this.isHandset());
  protected readonly groups = computed(() =>
    OFFICE_NAV.filter((group) => !group.role || this.auth.hasRole(group.role)),
  );
  protected readonly identity = computed(() => {
    const user = this.auth.user();
    return user ? `${user.name}, ${ROLE_LABEL[user.role]}` : '';
  });
  /** DI-04: Sign out is in the toolbar and in the handset drawer. */
  protected readonly signOut = injectSignOut();

  readonly #document = inject(DOCUMENT);
  private readonly menuButton = viewChild<unknown, ElementRef<HTMLElement>>('menuButton', { read: ElementRef });
  private readonly drawer = viewChild<unknown, ElementRef<HTMLElement>>('drawer', { read: ElementRef });

  constructor() {
    focusHeadingOnNavigation();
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
