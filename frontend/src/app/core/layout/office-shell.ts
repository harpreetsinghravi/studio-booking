import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
import { focusHeadingOnNavigation } from './focus-heading-on-navigation';
import { OFFICE_NAV } from './nav-items';
import { skipToMain } from './skip-to-main';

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
    MatButtonModule,
  ],
  templateUrl: './office-shell.html',
  styleUrl: './office-shell.scss',
})
export class OfficeShell {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  protected readonly skipToMain = skipToMain;
  readonly #router = inject(Router);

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

  constructor() {
    focusHeadingOnNavigation();
    // The drawer closes after choosing a destination.
    this.#router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.isHandset() && this.navOpen.set(false));
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
  }

  /** DI-04: Sign out is in the toolbar and in the handset drawer. */
  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.#router.navigateByUrl('/sign-in');
  }
}
