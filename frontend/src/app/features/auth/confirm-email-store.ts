import { Service, signal } from '@angular/core';
import { checkLink, confirmEmail } from '../../api/sdk.gen';
import type { LinkCheckResponse } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { tryAgainIn } from '../../shared/util/wait-minutes';

/** What the page of an email-change link shows. */
export type ConfirmStatus =
  | 'idle'
  | 'checking'
  /** A working link: nothing has changed yet. */
  | 'ready'
  | 'confirmed'
  | 'expired'
  /** Used: the address it was sent to was confirmed. */
  | 'used'
  /** Replaced by a newer link, or cancelled by a password change: it confirmed nothing. */
  | 'replaced'
  | 'taken'
  | 'invalid'
  /** The check didn't get through. */
  | 'unchecked'
  /** A confirmation got no answer, and nothing could be read that settles it. */
  | 'unsure'
  | 'no-link';

export const CONFIRM_MESSAGES = {
  busy: 'The system is busy, so your address hasn’t changed. Try again in a moment.',
  failed: 'We couldn’t confirm your address. Nothing was changed. Try again in a moment.',
  staff: 'A member of staff is signed in here. Sign out first, then open the link in the email again.',
} as const;

const PROBLEM_STATES: Readonly<Record<string, ConfirmStatus>> = {
  'link-expired': 'expired',
  'link-used': 'used',
  'link-superseded': 'replaced',
  'link-invalid': 'invalid',
  'email-in-use': 'taken',
};

const STATES: Readonly<Record<LinkCheckResponse['state'], ConfirmStatus>> = {
  VALID: 'ready',
  EXPIRED: 'expired',
  USED: 'used',
  SUPERSEDED: 'replaced',
  INVALID: 'invalid',
};

/** Shape of an emailed token in the API contract. */
const TOKEN = /^[A-Za-z0-9_-]{43,64}$/;

/**
 * Checking and using an email-change link (SCR-05, AC-34.2, AC-34.6). The token is held in memory only (ADR-004).
 * Provided by the page.
 */
@Service({ autoProvided: false })
export class ConfirmEmailStore {
  readonly #status = signal<ConfirmStatus>('idle');
  /** Why the last press came to nothing, under a link that still waits. */
  readonly #problem = signal('');
  /** Which link is the latest: the answer about one that has been replaced meanwhile is dropped. */
  #latest = 0;
  /** The token of a confirmation that got no answer: "used" from then on is that confirmation. */
  #unanswered: string | null = null;

  readonly status = this.#status.asReadonly();
  readonly problem = this.#problem.asReadonly();

  withoutLink(): void {
    this.#latest++;
    this.#problem.set('');
    this.#status.set('no-link');
  }

  /** Changes nothing: a mail scanner opens links too. A cut-off token is judged without a request. */
  async check(token: string): Promise<void> {
    const mine = ++this.#latest;
    this.#problem.set('');
    if (!TOKEN.test(token)) {
      this.#status.set('invalid');
      return;
    }
    this.#status.set('checking');
    const found = await this.#look(token);
    if (mine === this.#latest) this.#status.set(found ?? 'unchecked');
  }

  async confirm(token: string): Promise<void> {
    const mine = this.#latest;
    this.#problem.set('');
    const set = (status: ConfirmStatus, problem = '') => {
      if (mine !== this.#latest) return;
      this.#problem.set(problem);
      this.#status.set(status);
    };
    try {
      await this.#send(token);
      set('confirmed');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const slug = error.problem?.type.split('/').pop() ?? '';
      const state = PROBLEM_STATES[slug];
      // Used, after a press that got no answer: that press is what used it.
      if (state) return set(slug === 'link-used' && token === this.#unanswered ? 'confirmed' : state);
      if (isOutcomeUnknown(error) && !isBusy(error)) {
        this.#unanswered = token;
        const found = await this.#look(token);
        // Only "used" proves it: a link replaced meanwhile changed nothing.
        if (found === 'used') return set('confirmed');
        // Still unused is no proof: the request may yet arrive.
        return set(found === 'ready' || found === null ? 'unsure' : found);
      }
      // An earlier press may still go through: nothing is claimed against it.
      const status = token === this.#unanswered ? 'unsure' : 'ready';
      if (error.status === 429) return set(status, `Too many requests. ${tryAgainIn(error.retryAfter)}`);
      if (error.status === 403 && !error.isCsrfRefusal) return set(status, CONFIRM_MESSAGES.staff);
      return set(status, isBusy(error) ? CONFIRM_MESSAGES.busy : CONFIRM_MESSAGES.failed);
    }
  }

  /** A 401 says that the session this browser held is over, and nothing was done: the link is sent again without it. */
  async #send(token: string): Promise<void> {
    const call = async () => unwrap(confirmEmail({ body: { token } }));
    try {
      await call();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      await call();
    }
  }

  /** What the link is now; null where the server didn't say. */
  async #look(token: string): Promise<ConfirmStatus | null> {
    const call = async () => (await unwrap(checkLink({ body: { token } }))).data;
    try {
      const found = await call().catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) return call();
        throw error;
      });
      const state = STATES[found.state];
      if (!state) return null;
      // Another kind of link (a password one) is not one this page can use or explain.
      return found.purpose && found.purpose !== 'CHANGE_EMAIL' ? 'invalid' : state;
    } catch {
      return null;
    }
  }
}
