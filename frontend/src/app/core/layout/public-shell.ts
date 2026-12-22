import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { telHref } from '../../shared/util/tel-href';
import { AuthStore } from '../auth/auth-store';
import { StudioStore } from '../studio/studio-store';
import { focusHeadingOnNavigation } from './focus-heading-on-navigation';
import { ShellState } from './shell-state';
import { injectSignOut } from './sign-out';
import { skipToMain } from './skip-to-main';

/** G1: public shell. Skip link, demo notice, header, main, footer with the studio's contact details. */
@Component({
  selector: 'app-public-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './public-shell.html',
  styleUrl: './public-shell.scss',
})
export class PublicShell {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  protected readonly state = inject(ShellState);
  protected readonly skipToMain = skipToMain;
  protected readonly signOut = injectSignOut();

  constructor() {
    focusHeadingOnNavigation();
  }

  protected readonly telHref = telHref;
}
