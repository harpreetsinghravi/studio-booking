import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, Injector, afterNextRender, computed, inject, linkedSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { APP_NAME } from '../app-info';
import { AuthStore } from '../auth/auth-store';
import { NAV_ITEMS } from './nav-items';

/** Compact window size class (M3): < 600px. */
const COMPACT = '(max-width: 599.98px)';

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatToolbarModule,
    MatSidenavModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
})
export class AppShell {
  protected readonly auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);

  protected readonly appName = APP_NAME;
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe(COMPACT)
      .pipe(map((s) => s.matches)),
    {
      initialValue: false,
    },
  );
  /** Open by default on larger screens; resets whenever the size class changes. */
  protected readonly navOpen = linkedSignal(() => !this.isCompact());
  protected readonly navItems = computed(() => NAV_ITEMS.filter((item) => !item.role || this.auth.hasRole(item.role)));

  constructor() {
    let firstNavigation = true;
    this.#router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (this.isCompact()) {
          this.navOpen.set(false);
        }
        if (firstNavigation) {
          firstNavigation = false;
          return;
        }
        // Move focus to the new page's heading so screen-reader and keyboard users know the page changed.
        afterNextRender(() => document.querySelector<HTMLElement>('main h1')?.focus(), { injector: this.#injector });
      });
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.#router.navigate(['/login']);
  }
}
