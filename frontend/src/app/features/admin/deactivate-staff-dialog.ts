import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  DOCUMENT,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import type { StaffAccount } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { StaffStore, deactivateChange } from './staff-store';
import { clearIfStillSaid } from '../../shared/util/clear-if-still-said';

export interface DeactivateStaffData {
  readonly account: StaffAccount;
  /** The row has lost its buttons: put focus back on the list. */
  readonly focusList: () => void;
}

/**
 * SCR-15 deactivate confirmation (AC-04.1, AC-04.3, AC-04.4). It sends the request itself so that a refusal is shown
 * here, and announces the outcome itself, so that closing during sending (G7) cannot hide what happened.
 */
@Component({
  selector: 'app-deactivate-staff-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule, ErrorSummary],
  template: `
    <h2 mat-dialog-title>Deactivate {{ name }}?</h2>
    <mat-dialog-content>
      @if (problems().length > 0) {
        <app-error-summary [items]="problems()" />
      }
      @if (!blocked()) {
        <div id="deactivate-consequence" class="consequence">
          <p>
            @if (data.account.status === 'INVITED') {
              {{ name }}’s invitation stops working: they can’t set a password or sign in. Their email address is
              erased.
            } @else {
              {{ name }} will be signed out and can’t sign in again. Their email address and password are erased. Their
              name stays on past classes.
            }
          </p>
          <p class="irreversible">This can’t be undone.</p>
        </div>
      }
      @if (busy()) {
        <mat-progress-bar class="dialog-progress" mode="indeterminate" aria-label="Deactivating" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" mat-dialog-close cdkFocusInitial>
        {{ busy() || blocked() ? 'Close' : 'Keep account' }}
      </button>
      @if (!blocked()) {
        <button
          matButton="filled"
          type="button"
          class="destructive"
          aria-describedby="deactivate-consequence"
          [disabled]="busy()"
          disabledInteractive
          (click)="deactivate()"
        >
          {{ busy() ? 'Deactivating…' : 'Deactivate ' + name }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    h2,
    p,
    button {
      overflow-wrap: anywhere;
    }
    // What will happen is the text to read before confirming: full strength, body size.
    .consequence p {
      margin: 0 0 var(--space-2);
      color: var(--mat-sys-on-surface);
      font: 400 1rem/1.5rem var(--font-body);
      letter-spacing: normal;
    }
    .consequence .irreversible {
      margin-bottom: 0;
      font-weight: 600;
    }
    .destructive:not(.mat-mdc-button-disabled) {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class DeactivateStaffDialog {
  protected readonly data = inject<DeactivateStaffData>(MAT_DIALOG_DATA);
  readonly #store = inject(StaffStore);
  readonly #ref = inject<MatDialogRef<DeactivateStaffDialog>>(MatDialogRef);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #document = inject(DOCUMENT);
  readonly #injector = inject(Injector);
  #closed = false;
  /** A try that got no answer, also from an earlier opening: a later failure doesn't say that nothing changed. */
  readonly #lostAnswers = inject(LostAnswers);
  readonly #askedBy = this.#auth.user()?.id ?? '';
  readonly #change = deactivateChange(this.data.account.id);

  protected readonly name = this.data.account.name;
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  protected readonly problems = computed(() => {
    const message = this.refusal();
    if (!message) return [];
    // Refused because they teach: the way to those classes (AC-04.3, K7).
    const link = { route: '/office/classes', query: { teacher: this.data.account.id }, text: 'See classes' };
    return [this.blocked() ? { message, link } : { message }];
  });
  /** Refused for a reason that trying again cannot change: only the reason and "Close" remain. */
  protected readonly blocked = signal(false);
  private readonly summary = viewChild(ErrorSummary);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
    // "See classes" leaves the page: the dialog goes with it.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.#ref.close());
  }

  protected async deactivate(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    const announced = this.#announcer.announce('Deactivating…', 'polite');
    try {
      const account = await this.#store.deactivate(this.data.account.id);
      this.#lostAnswers.set(this.#askedBy, this.#change, false);
      this.#store.apply(account);
      this.#notifier.success(`${this.name}’s account is deactivated.`);
      this.#finish();
    } catch (error) {
      await this.#fail(error);
    } finally {
      clearIfStillSaid(this.#announcer, announced, this.#document, 'Deactivating…');
    }
  }

  #finish(): void {
    if (this.#closed) {
      this.data.focusList();
      return;
    }
    this.#ref.afterClosed().subscribe(() => this.data.focusList());
    this.#ref.close();
  }

  async #fail(error: unknown): Promise<void> {
    let message: string;
    if (error instanceof UnconfirmedChange) {
      this.#lostAnswers.set(this.#askedBy, this.#change, true);
      message = `We couldn’t confirm whether ${this.name} was deactivated. Check the list before you try again.`;
      this.#store.accounts.reload();
    } else if (error instanceof ApiError) {
      // A CSRF refusal is not a sign-out: nothing was done, and a retry uses a new token.
      if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
      else if (error.status === 401 || error.status === 403) {
        this.#ref.close(); // the signed-out or refused page takes over (error interceptor)
        return;
      }
      this.blocked.set(slugOf(error) === 'teaches-upcoming-classes');
      message = this.#refusalFor(error);
    } else {
      throw error;
    }
    if (this.#closed) {
      this.#notifier.error(message);
      return;
    }
    this.busy.set(false);
    this.refusal.set(message);
    afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }

  #refusalFor(error: ApiError): string {
    switch (slugOf(error)) {
      case 'teaches-upcoming-classes': {
        const count = error.problem?.upcomingClassCount ?? 1;
        return count === 1
          ? `${this.name} teaches 1 upcoming class. Reassign or cancel it first.`
          : `${this.name} teaches ${count} upcoming classes. Reassign or cancel them first.`;
      }
      case 'self-deactivation':
        return 'You can’t deactivate yourself while you’re the only admin.';
      // Another person’s row: only when two admins act on each other at once.
      case 'last-admin':
        return `${this.name} is the only admin. Make someone else an admin first.`;
      default:
        return this.#lostAnswers.has(this.#askedBy, this.#change)
          ? `We’re not sure whether ${this.name} was deactivated. Check the list before you try again.`
          : `${this.name} was not deactivated. Nothing changed. Try again.`;
    }
  }
}

function slugOf(error: ApiError): string | undefined {
  return error.problem?.type.split('/').pop();
}
