import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  DOCUMENT,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { ClassListStore } from './class-list-store';
import { clearIfStillSaid } from '../../shared/util/clear-if-still-said';

export interface DeleteClassData {
  readonly classId: string;
  readonly title: string;
  /** The class is not there any more: take its row away, say `result` and give focus a place. */
  readonly removed: (result: string) => void;
  /** The list may be out of date: read it again. */
  readonly stale: () => void;
}

/** `removed`: the row is gone. `cancel-instead`: refused, and the person chose to cancel the class (AC-14.2). */
export type DeleteClassClosed = 'removed' | 'cancel-instead';

/**
 * SCR-11 delete confirmation (AC-14.1). "Nobody has booked it" is only said after the class has been read, and the
 * server decides again when it is deleted. The outcome is announced even if the dialog was closed meanwhile.
 */
@Component({
  selector: 'app-delete-class-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule, ErrorSummary],
  template: `
    <h2 mat-dialog-title>Delete {{ data.title }}?</h2>
    <mat-dialog-content>
      @if (problems().length > 0) {
        <app-error-summary [items]="problems()" />
      }
      @switch (state()) {
        @case ('checking') {
          <p role="status">Checking whether anyone has booked it…</p>
        }
        @case ('ready') {
          <p id="delete-consequence">
            Nobody has booked it, so nothing else is affected. It comes off the public schedule and this list.
          </p>
          <p class="irreversible">This can’t be undone.</p>
        }
      }
      @if (busy()) {
        <mat-progress-bar class="dialog-progress" mode="indeterminate" aria-label="Deleting" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <!-- Where cancelling is offered instead, keeping the class is the safe answer and carries the weight (D3). -->
      <button
        [matButton]="offersCancel() ? 'filled' : 'text'"
        type="button"
        class="keep"
        mat-dialog-close
        cdkFocusInitial
      >
        {{ !offersCancel() && (busy() || state() === 'blocked') ? 'Close' : 'Keep class' }}
      </button>
      @if (offersCancel()) {
        <button matButton="outlined" type="button" class="destructive" [mat-dialog-close]="'cancel-instead'">
          Cancel class
        </button>
      }
      @if (state() === 'unread') {
        <button matButton="filled" type="button" (click)="check()">Try again</button>
      }
      @if (state() === 'ready') {
        <button
          matButton="filled"
          type="button"
          class="destructive"
          aria-describedby="delete-consequence"
          [disabled]="busy()"
          disabledInteractive
          (click)="delete()"
        >
          {{ busy() ? 'Deleting…' : 'Delete class' }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    h2,
    p {
      overflow-wrap: anywhere;
    }
    p {
      margin: 0 0 var(--space-2);
    }
    .irreversible {
      margin-bottom: 0;
      font-weight: 600;
    }
    .destructive:not(.mat-mdc-button-disabled) {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
      --mat-button-outlined-label-text-color: var(--mat-sys-error);
      --mat-button-outlined-outline-color: var(--mat-sys-error);
    }
  `,
})
export class DeleteClassDialog {
  protected readonly data = inject<DeleteClassData>(MAT_DIALOG_DATA);
  readonly #store = inject(ClassListStore);
  readonly #ref = inject<MatDialogRef<DeleteClassDialog, DeleteClassClosed>>(MatDialogRef);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #document = inject(DOCUMENT);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  #closed = false;

  /** `blocked`: nothing left to press but "Close". `unread`: the class could not be read. */
  protected readonly state = signal<'checking' | 'ready' | 'unread' | 'blocked'>('checking');
  protected readonly busy = signal(false);
  /** Scheduled and not started, so it can be cancelled where it can't be deleted. */
  protected readonly cancellable = signal(false);
  protected readonly offersCancel = computed(() => this.state() === 'blocked' && this.cancellable());
  /** A delete that got no answer, also before the dialog was opened again: nothing says it was not deleted. */
  readonly #lostAnswers = inject(LostAnswers);
  readonly #askedBy = this.#auth.user()?.id ?? '';
  readonly #change = `delete-class ${this.data.classId}`;
  readonly #refusal = signal<string | null>(null);
  protected readonly problems = computed(() => {
    const message = this.#refusal();
    return message ? [{ message }] : [];
  });
  private readonly summary = viewChild(ErrorSummary);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
    void this.check();
  }

  protected async check(): Promise<void> {
    // "Try again" goes while the class is read: its focus moves to the button that stays.
    this.#host.nativeElement.querySelector<HTMLElement>('button.keep')?.focus();
    this.state.set('checking');
    this.#refusal.set(null);
    try {
      const current = await this.#store.read(this.data.classId);
      if (this.#closed) return;
      if (!current) return this.#gone();
      this.cancellable.set(current.status === 'SCHEDULED' && !current.started);
      if (current.hasHistory) this.#block(this.#hasHistory());
      else this.state.set('ready');
    } catch (error) {
      if (this.#closed) return;
      // The signed-out or refused page takes over (error interceptor).
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return this.#ref.close();
      const about = this.#unsure() ? this.#notSure() : 'Nothing was deleted.';
      this.#show('unread', `We couldn’t check ${this.data.title}. ${about}`);
    }
  }

  protected async delete(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#refusal.set(null);
    const announced = this.#announcer.announce('Deleting…', 'polite');
    try {
      const outcome = await this.#store.delete(this.data.classId);
      if (outcome === 'gone') return this.#gone();
      this.#lostAnswers.set(this.#askedBy, this.#change, false);
      this.#finish(`${this.data.title} deleted.`);
    } catch (error) {
      await this.#fail(error);
    } finally {
      clearIfStillSaid(this.#announcer, announced, this.#document, 'Deleting…');
    }
  }

  #gone(): void {
    this.#finish(`${this.data.title} had already been deleted.`);
  }

  /** The list says the result: a message of the dialog's own would be said after whatever takes focus (SR-04). */
  #finish(result: string): void {
    if (this.#closed) {
      this.data.removed(result);
      return;
    }
    this.#ref.afterClosed().subscribe(() => this.data.removed(result));
    // 'removed': the button that opened the dialog is going, so focus is not sent back to it.
    this.#ref.close('removed');
  }

  async #fail(error: unknown): Promise<void> {
    let message: string;
    let next: 'ready' | 'blocked' = 'ready';
    if (error instanceof UnconfirmedChange) {
      this.#lostAnswers.set(this.#askedBy, this.#change, true);
      message = `We couldn’t confirm whether ${this.data.title} was deleted. Check the list before you try again.`;
      this.data.stale();
    } else if (error instanceof ApiError) {
      // A CSRF refusal is not a sign-out: nothing was done, and a retry uses a new token.
      if (error.isCsrfRefusal) await this.#auth.refreshCsrfToken();
      else if (error.status === 401 || error.status === 403) return this.#ref.close();
      if (error.problem?.type.endsWith('/class-has-history')) {
        next = 'blocked';
        message = this.#hasHistory();
      } else {
        message = this.#unsure() ? this.#notSure() : `${this.data.title} was not deleted. Try again.`;
      }
    } else {
      throw error;
    }
    if (this.#closed) {
      this.#notifier.error(message);
      return;
    }
    this.busy.set(false);
    this.#show(next, message);
  }

  #unsure(): boolean {
    return this.#lostAnswers.has(this.#askedBy, this.#change);
  }

  #notSure(): string {
    return `We’re not sure whether ${this.data.title} was deleted. Check the list before you try again.`;
  }

  #hasHistory(): string {
    const instead = this.cancellable() ? ' You can cancel it instead.' : '';
    return `${this.data.title} has had a booking or a waitlist entry, so it can’t be deleted.${instead}`;
  }

  #block(message: string): void {
    this.#show('blocked', message);
  }

  #show(state: 'ready' | 'unread' | 'blocked', message: string): void {
    this.state.set(state);
    this.#refusal.set(message);
    afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }
}
