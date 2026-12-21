import { Service, signal } from '@angular/core';
import { listStaffAccountsResource } from '../../api/@angular/common.gen';
import { inviteStaff } from '../../api/sdk.gen';
import type { InviteStaffRequest, StaffAccount } from '../../api/types.gen';
import { unwrap } from '../../core/http/api-error';

export const PAGE_SIZE = 50;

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

  /** Sends an invitation (72-hour set-password link by email). Throws ApiError: 409 email-in-use, 400 per field. */
  async invite(body: InviteStaffRequest): Promise<StaffAccount> {
    const { data } = await unwrap(inviteStaff({ body }));
    this.accounts.reload();
    return data;
  }
}
