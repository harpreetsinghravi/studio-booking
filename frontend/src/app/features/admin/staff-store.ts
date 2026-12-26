import { Service, Signal, effect, inject, signal, untracked } from '@angular/core';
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
import { LostAnswers } from '../../core/http/lost-answers';
import { UnconfirmedChange, isBusy, isOutcomeUnknown, readBack } from '../../core/http/outcome';

export const PAGE_SIZE = 50;

/** The changes made here, as {@link LostAnswers} knows them. */
export const roleChange = (staffId: string, role: StaffRole): string => `role ${staffId} ${role}`;
export const deactivateChange = (staffId: string): string => `deactivate ${staffId}`;
export const inviteChange = (email: string): string => `invite ${email.trim().toLowerCase()}`;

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
  readonly #lostAnswers = inject(LostAnswers);
  /** Addresses whose invitation got no answer. */
  readonly #unanswered = new Set<string>();
  readonly page = signal(0);
  readonly accounts = listStaffAccountsResource(() => ({
    query: { page: this.page(), size: PAGE_SIZE, sort: 'name,asc' },
  }));

  constructor() {
    effect(() => {
      if (!this.accounts.hasValue()) return;
      const { content } = this.accounts.value();
      untracked(() => content.forEach((account) => this.#shows(account)));
    });
  }

  /** One account with its ETag (`headers()`). Call from an injection context. */
  readAccount(id: Signal<string>) {
    const account = getStaffAccountResource(() => ({ path: { staffId: id() } }));
    effect(() => {
      if (!account.hasValue()) return;
      const value = account.value();
      untracked(() => this.#shows(value));
    });
    return account;
  }

  /** What an account as read shows to have happened, whoever asked for it: no doubt is left about that. */
  #shows(account: StaffAccount): void {
    this.#lostAnswers.shown(roleChange(account.id, account.role));
    if (account.status === 'DEACTIVATED') this.#lostAnswers.shown(deactivateChange(account.id));
    else if (account.email) this.#lostAnswers.shown(inviteChange(account.email));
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
   * {@link UnconfirmedChange} when no answer came and no invitation shows: it may still be saved.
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
      // `busy` is the server saying it changed nothing.
      if (!again && (isBusy(error) || !isOutcomeUnknown(error))) throw error;
      this.#unanswered.add(address);
      const found = again ? await this.#findInvitation(body) : await readBack(error, () => this.#findInvitation(body));
      // Not showing is not "not saved": the request may still be waiting its turn on the server.
      if (!found) throw again ? error : new UnconfirmedChange();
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
    data.content.forEach((account) => this.#shows(account));
    return data.content.find(
      (account) =>
        account.status === 'INVITED' &&
        account.email?.toLowerCase() === body.email.toLowerCase() &&
        account.name === body.name &&
        account.role === body.role,
    );
  }

  /**
   * Throws ApiError when the server refused and did nothing, {@link UnconfirmedChange} when no answer came and the
   * change does not show (yet).
   */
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
    this.#shows(data);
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
    if (isBusy(error)) throw error;
    const account = await readBack(error, read);
    if (done(account)) return account;
    // Not showing yet is not "not done": the request may still land.
    throw new UnconfirmedChange();
  }
}
