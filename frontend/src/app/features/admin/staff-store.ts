import { Service, Signal, signal } from '@angular/core';
import { getStaffAccountResource, listStaffAccountsResource } from '../../api/@angular/common.gen';
import {
  changeStaffRole,
  deactivateStaff,
  getCurrentUser,
  getStaffAccount,
  inviteStaff,
  listStaffAccounts,
} from '../../api/sdk.gen';
import type { InviteStaffRequest, StaffAccount, StaffRole } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isOutcomeUnknown, readBack } from '../../core/http/outcome';

export const PAGE_SIZE = 50;

export interface Invitation {
  readonly account: StaffAccount;
  /** Found by reading back, not answered by the request: it may be an older invitation, perhaps an expired one. */
  readonly readBack: boolean;
}

/**
 * Staff accounts (admin, SCR-15). Provided by the page, not the root, so a list never outlives the page that
 * showed it (a signed-out admin's data is gone with the page).
 */
@Service({ autoProvided: false })
export class StaffStore {
  /** Addresses whose invitation got no answer. */
  readonly #unanswered = new Set<string>();
  readonly page = signal(0);
  readonly accounts = listStaffAccountsResource(() => ({
    query: { page: this.page(), size: PAGE_SIZE, sort: 'name,asc' },
  }));

  /** One account with its ETag (`headers()`). Call from an injection context. */
  readAccount(id: Signal<string>) {
    return getStaffAccountResource(() => ({ path: { staffId: id() } }));
  }

  /** Shows the server's new version of a row at once, then re-reads the list. */
  apply(account: StaffAccount): void {
    if (this.accounts.hasValue()) {
      this.accounts.value.update((result) =>
        result ? { ...result, content: result.content.map((row) => (row.id === account.id ? account : row)) } : result,
      );
    }
    this.accounts.reload();
  }

  /**
   * Sends an invitation (72-hour set-password link by email). Throws ApiError: 409 email-in-use, 400 per field, or
   * {@link UnconfirmedChange} when it cannot be told whether the invitation was saved.
   */
  async invite(body: InviteStaffRequest): Promise<Invitation> {
    const address = body.email.toLowerCase();
    let account: StaffAccount;
    let wasReadBack = false;
    try {
      ({ data: account } = await unwrap(inviteStaff({ body })));
    } catch (error) {
      // "In use" after an attempt with no answer may be that very attempt.
      const again = error instanceof ApiError && error.status === 409 && this.#unanswered.has(address);
      if (!again && !isOutcomeUnknown(error)) throw error;
      this.#unanswered.add(address);
      const found = again ? await this.#findInvitation(body) : await readBack(error, () => this.#findInvitation(body));
      if (!found) throw error;
      account = found;
      wasReadBack = true;
    }
    this.#unanswered.delete(address);
    this.accounts.reload();
    return { account, readBack: wasReadBack };
  }

  /** A matching open invitation, if there is one: the newest accounts come first, so one page is enough. */
  async #findInvitation(body: InviteStaffRequest): Promise<StaffAccount | undefined> {
    const { data } = await unwrap(listStaffAccounts({ query: { page: 0, size: PAGE_SIZE, sort: 'createdAt,desc' } }));
    return data.content.find(
      (account) =>
        account.status === 'INVITED' &&
        account.email?.toLowerCase() === body.email.toLowerCase() &&
        account.name === body.name &&
        account.role === body.role,
    );
  }

  /** Throws ApiError when refused or not done, {@link UnconfirmedChange} when that cannot be told. */
  async deactivate(staffId: string): Promise<StaffAccount> {
    try {
      const { data } = await unwrap(deactivateStaff({ path: { staffId } }));
      return data;
    } catch (error) {
      return this.#verify(
        error,
        () => this.#read(staffId),
        (account) => account.status === 'DEACTIVATED',
      );
    }
  }

  /**
   * `etag` is the version of `current` being changed (If-Match; 412 when stale). `own`: it is the
   * signed-in person’s account. Errors as for {@link deactivate}.
   */
  async changeRole(current: StaffAccount, role: StaffRole, etag: string, own = false): Promise<StaffAccount> {
    const staffId = current.id;
    try {
      const { data } = await unwrap(
        changeStaffRole({ path: { staffId }, body: { role }, headers: { 'If-Match': etag } }),
      );
      return data;
    } catch (error) {
      // Having removed your own admin role, you may no longer read staff accounts: the session says what you are now.
      return this.#verify(
        error,
        () => (own ? this.#readOwn(current) : this.#read(staffId)),
        (account) => account.role === role,
      );
    }
  }

  async #read(staffId: string): Promise<StaffAccount> {
    const { data } = await unwrap(getStaffAccount({ path: { staffId } }));
    return data;
  }

  async #readOwn(current: StaffAccount): Promise<StaffAccount> {
    const { data } = await unwrap(getCurrentUser());
    return { ...current, role: data.role === 'ADMIN' ? 'ADMIN' : 'TEACHER' };
  }

  async #verify(
    error: unknown,
    read: () => Promise<StaffAccount>,
    done: (account: StaffAccount) => boolean,
  ): Promise<StaffAccount> {
    const account = await readBack(error, read);
    if (done(account)) return account;
    throw error;
  }
}
