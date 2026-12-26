import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormField, form } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import { Router } from '@angular/router';
import type { StaffAccount, StaffRole } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { injectFormSubmit } from '../../shared/util/form-submit';
import { ROLE_LABELS } from './staff-display';
import { StaffStore, roleChange } from './staff-store';

export interface ChangeRoleData {
  readonly account: StaffAccount;
  /** The account turned out to be deactivated: its row loses its buttons, so put focus back on the list. */
  readonly focusList: () => void;
}

/**
 * SCR-15 "Change role" dialog (AC-05.1, AC-05.2). Reads the account on opening for its current role and version
 * (ETag → If-Match; 412 shows the newer role). Announces the outcome itself, as closing during sending is allowed.
 */
@Component({
  selector: 'app-change-role-dialog',
  imports: [
    FormField,
    MatDialogModule,
    MatButtonModule,
    MatRadioModule,
    MatProgressBarModule,
    ErrorState,
    ErrorSummary,
  ],
  templateUrl: './change-role-dialog.html',
  styleUrl: './role-field.scss',
})
export class ChangeRoleDialog {
  protected readonly data = inject<ChangeRoleData>(MAT_DIALOG_DATA);
  readonly #store = inject(StaffStore);
  readonly #ref = inject<MatDialogRef<ChangeRoleDialog>>(MatDialogRef);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #submit = injectFormSubmit();
  #closed = false;
  #focused = false;
  /** A save that got no answer, also from an earlier opening: a later failure doesn't say that nothing changed. */
  readonly #lostAnswers = inject(LostAnswers);
  readonly #askedBy = this.#auth.user()?.id ?? '';

  protected readonly name = this.data.account.name;
  protected readonly isSelf = this.data.account.id === this.#auth.user()?.id;
  protected readonly account = this.#store.readAccount(signal(this.data.account.id));
  protected readonly current = computed(() => (this.account.hasValue() ? this.account.value() : undefined));
  protected readonly deactivated = computed(() => this.current()?.status === 'DEACTIVATED');

  /** Follows the account: a newer version replaces the choice, so that it is made against what is shown. */
  protected readonly model = linkedSignal(() => ({ role: this.current()?.role ?? this.data.account.role }));
  protected readonly roleForm = form(this.model);
  /** Refused because it would leave no admin: trying again cannot help, so only the reason and "Close" remain. */
  protected readonly blocked = signal(false);
  protected readonly consequence = computed(() => {
    const role = this.model().role;
    const current = this.current()?.role;
    if (current && role === current) {
      return `Current role: ${ROLE_LABELS[current]}. Admins can also manage staff accounts.`;
    }
    if (role === 'ADMIN') return `${this.name} will be able to manage staff accounts the next time they open a page.`;
    return this.isSelf
      ? 'You will no longer be able to manage staff accounts, and you will leave this page.'
      : `${this.name} will no longer be able to manage staff accounts.`;
  });
  /** Why the last save did nothing. Not a form error: re-reading the account would clear that with the model. */
  protected readonly refusal = signal<string | null>(null);
  protected readonly problems = computed(() => {
    const message = this.refusal();
    return message ? [{ message }] : [];
  });
  private readonly summary = viewChild(ErrorSummary);
  private readonly dismiss = viewChild<unknown, ElementRef<HTMLButtonElement>>('dismiss', { read: ElementRef });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#closed = true));
    effect(() => {
      const error = this.account.error();
      // The session ended or the role changed elsewhere: the signed-out or refused page must not be covered.
      if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)) this.#ref.close();
    });
    // The radios arrive after the dialog opens: move focus to the chosen one, as to any first field (G7).
    effect(() => {
      if (!this.current() || this.deactivated() || this.#focused) return;
      this.#focused = true;
      afterNextRender(
        () => this.#host.nativeElement.querySelector<HTMLInputElement>('input[type=radio]:checked')?.focus(),
        { injector: this.#injector },
      );
    });
  }

  /** The retry button goes while loading: keep focus on a button that stays (WCAG 2.4.3). */
  protected retry(): void {
    this.dismiss()?.nativeElement.focus();
    this.account.reload();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const current = this.current();
    const etag = this.account.headers()?.get('ETag');
    if (!current || !etag || this.account.isLoading() || this.roleForm().submitting()) return;
    const role = this.model().role;
    if (role === current.role) {
      this.#ref.close();
      return;
    }
    this.refusal.set(null);
    await this.#submit(this.model, this.roleForm, 'Saving…', async () => {
      try {
        const account = await this.#store.changeRole(current, role, etag, this.isSelf);
        this.#lostAnswers.set(this.#askedBy, roleChange(current.id, role), false);
        await this.#done(account);
      } catch (error) {
        const message = await this.#failure(error, role);
        if (message === null) return undefined;
        if (this.#closed) this.#notifier.error(message);
        else this.refusal.set(message);
      }
      return undefined;
    });
    if (this.refusal() && !this.#closed) afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }

  async #done(account: StaffAccount): Promise<void> {
    this.#ref.close();
    if (this.isSelf && account.role !== 'ADMIN') {
      // This page is no longer theirs: re-read who is signed in (the navigation follows) and leave.
      // The list is not re-read, which would be refused.
      await this.#auth.refresh();
      await this.#router.navigateByUrl('/office/classes');
      this.#notifier.success('You’re now a teacher. You can no longer manage staff accounts.');
      return;
    }
    this.#store.apply(account);
    this.#notifier.success(`${this.name} is now ${article(account.role)}.`);
  }

  /** The message for a change that was not made, or null when a system page takes over. */
  async #failure(error: unknown, role: StaffRole): Promise<string | null> {
    if (error instanceof UnconfirmedChange) {
      this.#lostAnswers.set(this.#askedBy, roleChange(this.data.account.id, role), true);
      // Your own role may be gone: reading staff data again would be refused and replace this page.
      if (!this.isSelf) {
        this.account.reload();
        this.#store.accounts.reload();
      }
      return `We couldn’t confirm whether ${this.name} is now ${article(role)}. Check the role before you try again.`;
    }
    if (!(error instanceof ApiError)) throw error;
    const unsure = this.#lostAnswers.has(this.#askedBy, roleChange(this.data.account.id, role));
    if (error.isCsrfRefusal) {
      await this.#auth.refreshCsrfToken();
    } else if (error.status === 401 || error.status === 403) {
      this.#ref.close();
      return null;
    } else if (error.status === 412) {
      this.account.reload();
      this.#store.accounts.reload();
      // After a lost answer the change in between may have been this person's own.
      return unsure
        ? `${this.name}’s account has changed since. We’re not sure whether your earlier save did that. Check the role and save again.`
        : `${this.name}’s account was changed by someone else. Nothing was saved. Check the role and save again.`;
    } else if (error.status === 404) {
      this.#store.accounts.reload();
      return unsure ? 'This account no longer exists.' : 'This account no longer exists. Nothing was saved.';
    } else if (error.problem?.type.endsWith('last-admin')) {
      this.blocked.set(true);
      return this.isSelf
        ? 'You’re the only admin. Make someone else an admin first.'
        : `${this.name} is the only admin. Make someone else an admin first.`;
    }
    return unsure
      ? `We’re not sure whether ${this.name} is now ${article(role)}. Check the role before you try again.`
      : `${this.name}’s role was not changed. Try again.`;
  }

  protected closeDeactivated(): void {
    this.#ref.afterClosed().subscribe(() => this.data.focusList());
    this.#store.accounts.reload();
    this.#ref.close();
  }

  protected roleLabel(role: StaffRole): string {
    return ROLE_LABELS[role];
  }
}

function article(role: StaffRole): string {
  return role === 'ADMIN' ? 'an admin' : 'a teacher';
}
