import { BreakpointObserver } from '@angular/cdk/layout';
import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, numberAttribute } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { Role, UserStatus, UserSummary } from '../../api/types.gen';
import { toProblem } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { PageHeader } from '../../shared/ui/page-header/page-header';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { ROLES, ROLE_LABELS, STATUSES, STATUS_DISPLAY, roleList } from './user-display';
import { UserQuery, UsersStore } from './users-store';

type SortValue = NonNullable<UserQuery['sort']>;
const SORTS: readonly SortValue[] = [
  'displayName,asc',
  'displayName,desc',
  'email,asc',
  'email,desc',
  'createdAt,desc',
  'createdAt,asc',
];

@Component({
  selector: 'app-user-list-page',
  imports: [
    DatePipe,
    RouterLink,
    MatTableModule,
    MatSortModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    PageHeader,
    StatusChip,
    EmptyState,
    ErrorState,
  ],
  templateUrl: './user-list-page.html',
  styleUrl: './user-list-page.scss',
})
export class UserListPage {
  readonly #router = inject(Router);
  readonly #store = inject(UsersStore);
  readonly #notifier = inject(Notifier);

  // URL query parameters (withComponentInputBinding): filters are shareable and back-button safe.
  readonly q = input<string>();
  readonly role = input<Role>();
  readonly status = input<UserStatus>();
  readonly sort = input<string>();
  readonly page = input(0, { transform: numberAttribute });
  readonly size = input(20, { transform: numberAttribute });

  protected readonly query = computed<UserQuery>(() => ({
    q: this.q() || undefined,
    role: this.role(),
    status: this.status(),
    sort: SORTS.includes(this.sort() as SortValue) ? (this.sort() as SortValue) : 'displayName,asc',
    page: Math.max(0, this.page() || 0),
    size: [20, 50, 100].includes(this.size()) ? this.size() : 20,
  }));
  protected readonly users = this.#store.list(this.query);

  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 599.98px)')
      .pipe(map((s) => s.matches)),
    {
      initialValue: false,
    },
  );
  protected readonly columns = ['displayName', 'roles', 'status', 'createdAt'];
  protected readonly roles = ROLES;
  protected readonly statuses = STATUSES;
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly statusDisplay = STATUS_DISPLAY;
  protected readonly roleList = roleList;

  /** Typed accessor for table rows (mat-table row context is untyped). */
  protected statusOf(user: UserSummary) {
    return STATUS_DISPLAY[user.status];
  }

  protected readonly pageInfo = computed(() => (this.users.hasValue() ? this.users.value().page : undefined));
  protected readonly hasFilters = computed(() => !!(this.q() || this.role() || this.status()));
  protected readonly isFirstLoad = computed(() => this.users.isLoading() && !this.users.hasValue());
  protected readonly errorReference = computed(() => toProblem(this.users.error())?.correlationId);
  protected readonly activeSort = computed(() => {
    const [active, direction] = (this.query().sort ?? 'displayName,asc').split(',');
    return { active, direction: direction as 'asc' | 'desc' };
  });
  protected readonly context = computed(() => {
    const page = this.pageInfo();
    return page ? `${page.totalElements} ${page.totalElements === 1 ? 'user' : 'users'}` : undefined;
  });

  constructor() {
    // Announce result counts to screen-reader users (WCAG 4.1.3). Side effect at the boundary only.
    effect(() => {
      const context = this.context();
      if (context && !this.users.isLoading()) this.#notifier.announce(`${context} found`);
    });
  }

  protected search(value: string): void {
    this.navigate({ q: value.trim() || undefined, page: undefined });
  }

  protected filterRole(role: Role | undefined): void {
    this.navigate({ role, page: undefined });
  }

  protected filterStatus(status: UserStatus | undefined): void {
    this.navigate({ status, page: undefined });
  }

  protected clearFilters(): void {
    this.navigate({ q: undefined, role: undefined, status: undefined, page: undefined });
  }

  protected changeSort(sort: Sort): void {
    this.navigate({ sort: sort.direction ? `${sort.active},${sort.direction}` : undefined, page: undefined });
  }

  protected changePage(event: PageEvent): void {
    this.navigate({ page: event.pageIndex || undefined, size: event.pageSize === 20 ? undefined : event.pageSize });
  }

  private navigate(params: Record<string, string | number | undefined>): void {
    void this.#router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }
}
