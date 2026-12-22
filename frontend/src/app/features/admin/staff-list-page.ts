import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, ViewContainerRef, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { map } from 'rxjs';
import type { StaffAccount } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { toProblem } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { InviteStaffDialog } from './invite-staff-dialog';
import { PAGE_SIZE, StaffStore } from './staff-store';
import { ROLE_LABELS, STATUS_DISPLAY } from './staff-display';

/** SCR-15 staff accounts (admin only). Staff only, never customers (FR-90). */
@Component({
  selector: 'app-staff-list-page',
  imports: [
    MatTableModule,
    MatPaginatorModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    PageHeader,
    StatusChip,
    ErrorState,
  ],
  providers: [StaffStore],
  templateUrl: './staff-list-page.html',
  styleUrl: './staff-list-page.scss',
})
export class StaffListPage {
  readonly #store = inject(StaffStore);
  readonly #dialog = inject(MatDialog);
  readonly #viewContainer = inject(ViewContainerRef);
  readonly #notifier = inject(Notifier);
  readonly #auth = inject(AuthStore);

  protected readonly accounts = this.#store.accounts;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly columns = ['name', 'email', 'role', 'status'];
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 859.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  protected readonly isFirstLoad = computed(() => this.accounts.isLoading() && !this.accounts.hasValue());
  protected readonly errorReference = computed(() => toProblem(this.accounts.error())?.correlationId);
  protected readonly context = computed(() => {
    if (!this.accounts.hasValue()) return undefined;
    const total = this.accounts.value().page.totalElements;
    return `${total} ${total === 1 ? 'person' : 'people'}`;
  });
  /** AC-03.7: the signed-in admin is the only staff member. */
  protected readonly onlyMe = computed(() => {
    if (!this.accounts.hasValue()) return false;
    const { content, page } = this.accounts.value();
    return page.totalElements === 1 && content[0]?.id === this.#auth.user()?.id;
  });

  constructor() {
    // Announce the result count to screen-reader users (WCAG 4.1.3). Side effect at the boundary only.
    effect(() => {
      const context = this.context();
      if (context && !this.accounts.isLoading()) this.#notifier.announce(`${context} on staff accounts`);
    });
  }

  protected isMe(account: StaffAccount): boolean {
    return account.id === this.#auth.user()?.id;
  }

  protected roleLabel(account: StaffAccount): string {
    return ROLE_LABELS[account.role];
  }

  protected statusOf(account: StaffAccount) {
    return STATUS_DISPLAY[account.status];
  }

  protected invite(): void {
    // The dialog is opened from this view so it sees this page's StaffStore.
    this.#dialog
      .open<InviteStaffDialog, undefined, StaffAccount>(InviteStaffDialog, {
        viewContainerRef: this.#viewContainer,
        width: '32rem',
        maxWidth: 'calc(100vw - 32px)', // 16px margins on handsets (m5)
      })
      .afterClosed()
      .subscribe((account) => {
        if (account) {
          this.#notifier.success(`Invitation sent to ${account.email}. The link works for 72 hours.`);
        }
      });
  }

  protected changePage(event: PageEvent): void {
    this.#store.page.set(event.pageIndex);
  }
}
