import { Service, Signal, signal } from '@angular/core';
import { getStaffAccountResource, listStaffAccountsResource } from '../../api/@angular/common.gen';
import { changeStaffRole, deactivateStaff, getStaffAccount, inviteStaff } from '../../api/sdk.gen';
import type { InviteStaffRequest, StaffAccount, StaffRole } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';

export const PAGE_SIZE = 50;

/** A change whose result is unknown: the request got no usable answer and the account could not be re-read. */
export class UnconfirmedChange extends Error {}

/**
 * Staff accounts (admin, SCR-15). Provided by the page, not the root, so a list never outlives the page that
 * showed it (a signed-out admin's data is gone with the page).
 */
@Service({ autoProvided: false })
export class StaffStore {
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

  /** Sends an invitation (72-hour set-password link by email). Throws ApiError: 409 email-in-use, 400 per field. */
  async invite(body: InviteStaffRequest): Promise<StaffAccount> {
    const { data } = await unwrap(inviteStaff({ body }));
    this.accounts.reload();
    return data;
  }

  /** Throws ApiError when refused or not done, {@link UnconfirmedChange} when that cannot be told. */
  async deactivate(staffId: string): Promise<StaffAccount> {
    try {
      const { data } = await unwrap(deactivateStaff({ path: { staffId } }));
      return data;
    } catch (error) {
      return this.#verify(staffId, error, (account) => account.status === 'DEACTIVATED');
    }
  }

  /** `etag` is the version being changed (If-Match; 412 when stale). Errors as for {@link deactivate}. */
  async changeRole(staffId: string, role: StaffRole, etag: string): Promise<StaffAccount> {
    try {
      const { data } = await unwrap(
        changeStaffRole({ path: { staffId }, body: { role }, headers: { 'If-Match': etag } }),
      );
      return data;
    } catch (error) {
      return this.#verify(staffId, error, (account) => account.role === role);
    }
  }

  /**
   * No answer, or a server error, does not say whether the change happened (the response may have been lost after
   * the commit). Reading the account does.
   */
  async #verify(staffId: string, error: unknown, done: (account: StaffAccount) => boolean): Promise<StaffAccount> {
    if (!(error instanceof ApiError) || (error.status !== 0 && error.status < 500)) throw error;
    let account: StaffAccount;
    try {
      ({ data: account } = await unwrap(getStaffAccount({ path: { staffId } })));
    } catch {
      throw new UnconfirmedChange();
    }
    if (done(account)) return account;
    throw error;
  }
}
