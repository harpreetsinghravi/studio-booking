import { Component, ElementRef, computed, inject, linkedSignal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { telHref } from '../../shared/util/tel-href';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
import { AccountMenu } from './account-menu';
import { ConfirmBanner } from './confirm-banner';
import { focusHeadingOnNavigation } from './focus-heading-on-navigation';
import { ShellState } from './shell-state';
import { injectSignOut } from './sign-out';
import { skipToMain } from './skip-to-main';

/** G1: public shell. Skip link, demo notice, header, main, footer with the studio's contact details. */
@Component({
  selector: 'app-public-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AccountMenu, ConfirmBanner],
  host: { '(keydown.escape)': 'closeMenu()' },
  templateUrl: './public-shell.html',
  styleUrl: './public-shell.scss',
})
export class PublicShell {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  protected readonly state = inject(ShellState);
  protected readonly skipToMain = skipToMain;
  protected readonly signOut = injectSignOut();

  readonly #router = inject(Router);
  readonly #url = toSignal(
    this.#router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.#router.url },
  );
  /** "Schedule" is the current section on the schedule and on a class's page (prototype A). */
  protected readonly onSchedule = () => /^\/(classes\/[^/?#]+)?([?#].*)?$/.test(this.#url());
  /** SCR-03: the sign-up page offers signing in beside its form, not in the header. */
  protected readonly onSignUp = computed(() => /^\/sign-up([?#]|$)/.test(this.#url()));
  protected readonly onConfirmEmail = computed(() => /^\/confirm-email([?#]|$)/.test(this.#url()));
  /** The handset's "Menu" disclosure; any navigation closes it. */
  protected readonly menuOpen = linkedSignal({ source: () => this.#url(), computation: () => false });
  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');

  constructor() {
    focusHeadingOnNavigation();
  }

  protected closeMenu(): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    this.menuButton()?.nativeElement.focus();
  }

  protected readonly telHref = telHref;
}
