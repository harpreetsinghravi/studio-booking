import { BreakpointObserver } from '@angular/cdk/layout';
import { ComponentType } from '@angular/cdk/portal';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  ViewContainerRef,
  afterNextRender,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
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
import { keepRowFocus } from '../../shared/util/keep-row-focus';
import { ChangeRoleData, ChangeRoleDialog } from './change-role-dialog';
import { DeactivateStaffData, DeactivateStaffDialog } from './deactivate-staff-dialog';
import { InviteStaffDialog } from './invite-staff-dialog';
import { PAGE_SIZE, StaffStore } from './staff-store';
import { ROLE_LABELS, STATUS_DISPLAY } from './staff-display';
import { AppIcon } from '../../shared/ui/icon/app-icon';

/** SCR-15 staff accounts (admin only). Staff only, never customers (FR-90). */
@Component({
  selector: 'app-staff-list-page',
  imports: [
    MatTableModule,
    MatPaginatorModule,
    MatButtonModule,
    MatIconModule,
    AppIcon,
    MatProgressBarModule,
    PageHeader,
    StatusChip,
    ErrorState,
    NgTemplateOutlet,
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
  readonly #injector = inject(Injector);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The table or, on handsets, the card list. */
  private readonly list = viewChild<unknown, ElementRef<HTMLElement>>('list', { read: ElementRef });

  /** DI-12, OI-B12: there is no "send a new link"; the API gives no expiry time, so every invitation says it. */
  protected readonly expiredHelp = 'Link expired? Deactivate this account and invite them again.';
  protected readonly accounts = this.#store.accounts;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly columns = ['name', 'email', 'role', 'status', 'actions'];
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 859.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  protected readonly isFirstLoad = computed(() => this.accounts.isLoading() && !this.accounts.hasValue());
  protected readonly errorReference = computed(() => toProblem(this.accounts.error())?.correlationId);
  /**
   * The API cannot sort by status, so deactivated people are moved last (and counted apart) only when the whole list
   * is on this page. With more pages the server's order and total are shown as they are.
   */
  readonly #isWholeList = computed(() => this.accounts.hasValue() && this.accounts.value().page.totalPages <= 1);
  protected readonly rows = computed(() => {
    if (!this.accounts.hasValue()) return [];
    const { content } = this.accounts.value();
    return this.#isWholeList()
      ? [...content].sort((a, b) => Number(isDeactivated(a)) - Number(isDeactivated(b)))
      : content;
  });
  readonly #deactivatedCount = computed(() => (this.#isWholeList() ? this.rows().filter(isDeactivated).length : 0));
  protected readonly caption = computed(() =>
    this.#deactivatedCount() > 0 ? 'Staff accounts, by name, deactivated last' : 'Staff accounts, by name',
  );
  protected readonly context = computed(() => {
    if (!this.accounts.hasValue()) return undefined;
    const deactivated = this.#deactivatedCount();
    const people = this.accounts.value().page.totalElements - deactivated;
    const count = `${people} ${people === 1 ? 'person' : 'people'}`;
    return deactivated > 0 ? `${count}, ${deactivated} deactivated` : count;
  });
  /** Keeps the count line's height while the first page loads (_shared.md G5: no layout shift). */
  protected readonly countLine = computed(() => (this.isFirstLoad() ? '\u00a0' : this.context()));
  /** AC-03.7: the signed-in admin is the only staff member. */
  protected readonly onlyMe = computed(() => {
    if (!this.accounts.hasValue()) return false;
    const { content, page } = this.accounts.value();
    return page.totalElements === 1 && content[0]?.id === this.#auth.user()?.id;
  });

  #announced: string | undefined;

  constructor() {
    keepRowFocus(this.rows);
    // Announce the result count to screen-reader users (WCAG 4.1.3). Side effect at the boundary only.
    // Only when it changes: a re-read after a change must not talk over that change's own message.
    effect(() => {
      const context = this.context();
      if (context && context !== this.#announced && !this.accounts.isLoading()) {
        this.#announced = context;
        this.#notifier.announce(`${context} on staff accounts`);
      }
    });
  }

  /** Role changes are for people who have joined; an invitation can only be withdrawn (SCR-15 wireframe). */
  protected canChangeRole(account: StaffAccount): boolean {
    return account.status === 'ACTIVE';
  }

  /** Never your own account (FR-78); a deactivated one has nothing left to deactivate. */
  protected canDeactivate(account: StaffAccount): boolean {
    return !isDeactivated(account) && !this.isMe(account);
  }

  protected trackById(_index: number, account: StaffAccount): string {
    return account.id;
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
    this.#open<InviteStaffDialog, undefined>(InviteStaffDialog, undefined);
  }

  protected changeRole(account: StaffAccount): void {
    this.#open<ChangeRoleDialog, ChangeRoleData>(ChangeRoleDialog, { account, focusList: () => this.#focusList() });
  }

  protected deactivate(account: StaffAccount): void {
    this.#open<DeactivateStaffDialog, DeactivateStaffData>(DeactivateStaffDialog, {
      account,
      focusList: () => this.#focusList(),
    });
  }

  /** After an action whose row buttons have gone (SCR-15: focus returns to the table, named by its caption). */
  #focusList(): void {
    afterNextRender(() => this.list()?.nativeElement.focus(), { injector: this.#injector });
  }

  #open<C, D>(component: ComponentType<C>, data: D): void {
    this.#dialog.open<C, D>(component, {
      data,
      viewContainerRef: this.#viewContainer,
      width: '32rem',
      maxWidth: 'calc(100vw - 32px)', // 16px margins on handsets (m5)
    });
  }

  /** The retry button goes while loading: the page heading stays (WCAG 2.4.3). */
  protected retry(): void {
    this.accounts.reload();
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  protected changePage(event: PageEvent): void {
    this.#store.page.set(event.pageIndex);
  }
}

function isDeactivated(account: StaffAccount): boolean {
  return account.status === 'DEACTIVATED';
}
