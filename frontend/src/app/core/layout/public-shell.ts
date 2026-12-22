import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
import { focusHeadingOnNavigation } from './focus-heading-on-navigation';
import { ShellState } from './shell-state';
import { skipToMain } from './skip-to-main';

/** G1: public shell. Skip link, demo notice, header, main, footer with the studio's contact details. */
@Component({
  selector: 'app-public-shell',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './public-shell.html',
  styleUrl: './public-shell.scss',
})
export class PublicShell {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  protected readonly state = inject(ShellState);
  protected readonly skipToMain = skipToMain;
  readonly #router = inject(Router);

  constructor() {
    focusHeadingOnNavigation();
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.#router.navigateByUrl('/sign-in');
  }

  /** `tel:` target without spaces, brackets or dashes. */
  protected telHref(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, '')}`;
  }
}
