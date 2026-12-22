import { Component, DestroyRef, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { AuthStore } from '../auth/auth-store';
import { ShellState } from '../layout/shell-state';
import { StudioStore } from '../studio/studio-store';

/** SCR-17 "Generic error" and "Offline", shown at the requested URL when the session check got no answer. */
@Component({
  selector: 'app-unavailable-page',
  imports: [SystemMessage, MatButtonModule],
  template: `
    <app-system-message [heading]="text().heading" [message]="text().message">
      <button matButton="filled" type="button" (click)="retry()">Try again</button>
    </app-system-message>
  `,
})
export class UnavailablePage {
  readonly #auth = inject(AuthStore);
  readonly #studio = inject(StudioStore);

  protected readonly text = computed(() => {
    if (this.#auth.outage() === 'offline') {
      return {
        heading: 'You’re offline',
        message: 'We can’t reach the studio’s system. Check your connection and try again.',
      };
    }
    const phone = this.#studio.details()?.phone;
    const call = phone ? `, or call the studio on ${phone}` : '';
    return {
      heading: 'Something went wrong on our side',
      message: `Nothing you did caused this, and your bookings haven’t changed. Try again${call}.`,
    };
  });

  constructor() {
    const shell = inject(ShellState);
    shell.setPlainHeader(true); // who is signed in is unknown: offer neither Sign in nor Sign out
    inject(DestroyRef).onDestroy(() => shell.setPlainHeader(false));
  }

  protected retry(): void {
    location.reload();
  }
}
