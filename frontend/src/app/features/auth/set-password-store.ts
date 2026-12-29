import { Service, computed, signal } from '@angular/core';
import { checkLink, resendEmailConfirmation, setPasswordWithLink } from '../../api/sdk.gen';
import type { LinkCheckResponse, LinkPurpose, LinkState } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown, readBack } from '../../core/http/outcome';
import { tryAgainIn } from '../../shared/util/wait-minutes';

/** What the set-password page is showing. `done` follows a successful save; `no-link` is an address without one. */
export type LinkStatus = 'idle' | 'checking' | LinkState | 'done' | 'maybe-saved' | 'unavailable' | 'no-link';

const NOT_SAVED = 'We couldn’t save your password. Nothing was changed. Try again.';
const UNCONFIRMED =
  'We couldn’t confirm whether your password was saved. Try signing in. If that doesn’t work, try again.';

/** True whether an email goes out or the hourly limit holds it back (NFR-12): the answer is the same (S2). */
export const LINK_REQUESTED =
  'We’ve got your request. If a new email arrives at the address the old link went to, open it to choose your ' +
  'password. If nothing arrives in a few minutes, try again in an hour.';
/** Staff have no sign-up link; the holder of this one is someone else at the same browser. */
export const STAFF_SIGNED_IN =
  'A member of staff is signed in here. Sign out first, then open the link in the email again.';
export const RESEND_UNKNOWN =
  'We couldn’t confirm whether the email was sent. Check your inbox and spam folder before you ask again.';
export const RESEND_FAILED = 'We couldn’t send the link. Try again in a moment.';

/** Problem slugs of a refused link (FR-13), mapped to the link states the page already knows. */
const LINK_PROBLEMS: Readonly<Record<string, LinkState>> = {
  'link-expired': 'EXPIRED',
  'link-used': 'USED',
  'link-superseded': 'SUPERSEDED',
  'link-invalid': 'INVALID',
};

/** The links this page takes; an email-change link belongs to another page. */
const PASSWORD_LINKS: readonly LinkPurpose[] = ['CONFIRM_EMAIL', 'RESET_PASSWORD', 'SET_PASSWORD'];

/** Shape of an emailed token in the API contract (LinkCheckRequest.token). */
const TOKEN = /^[A-Za-z0-9_-]{43,64}$/;

export interface PasswordRefusal {
  /** Set when the page moves on from the form: the link changed state, or the save may have happened. */
  readonly link?: LinkStatus;
  /** Field errors by API field name (`newPassword`). */
  readonly fieldErrors: readonly { field: string; code: string; message: string }[];
  readonly message?: string;
}

/**
 * Link check, password set and new sign-up link for SCR-07. The token lives in memory only (ADR-004). Provided by the
 * page, so that an answer that comes after the page has gone changes nothing on the next one.
 */
@Service({ autoProvided: false })
export class SetPasswordStore {
  readonly #status = signal<LinkStatus>('idle');
  readonly #purpose = signal<LinkPurpose | null>(null);
  readonly #email = signal<string | null>(null);
  /** Which check is the latest: the answer about a link that has been replaced meanwhile is dropped. */
  #latest = 0;

  /** The token of a save that got no answer: "used" on a later try is then most likely that save. */
  #unanswered: string | null = null;

  readonly status = this.#status.asReadonly();
  readonly purpose = this.#purpose.asReadonly();
  /** Whom the password is for; only a working link says. */
  readonly email = this.#email.asReadonly();
  readonly isStaffLink = computed(() => this.#purpose() === 'SET_PASSWORD');
  readonly isSignUpLink = computed(() => this.#purpose() === 'CONFIRM_EMAIL');

  /**
   * The address holds no link: reloaded, reached with Back or typed, after the token left it. Nothing is known about
   * the emailed link, so nothing is asked and nothing is said against it (OI-H6).
   */
  withoutLink(): void {
    this.#latest++;
    this.#purpose.set(null);
    this.#email.set(null);
    this.#status.set('no-link');
  }

  /**
   * Posts the token to `/auth/link-checks`, which changes nothing; a missing or malformed (e.g. truncated) token is
   * answered INVALID without a request.
   */
  async check(token: string | null): Promise<void> {
    const mine = ++this.#latest;
    this.#purpose.set(null);
    this.#email.set(null);
    if (!token || !TOKEN.test(token)) {
      this.#status.set('INVALID');
      return;
    }
    this.#status.set('checking');
    let found: LinkCheckResponse;
    try {
      found = await this.#look(token);
    } catch {
      if (mine === this.#latest) this.#status.set('unavailable');
      return;
    }
    if (mine !== this.#latest) return;
    const usable = !!found.purpose && PASSWORD_LINKS.includes(found.purpose);
    this.#purpose.set(found.purpose ?? null);
    this.#email.set(found.email ?? null);
    this.#status.set(found.state === 'VALID' && !usable ? 'INVALID' : found.state);
  }

  /** Returns null on success, otherwise how the server refused. */
  async setPassword(token: string, newPassword: string): Promise<PasswordRefusal | null> {
    const mine = this.#latest;
    try {
      await unwrap(setPasswordWithLink({ body: { token, newPassword } }));
      if (mine === this.#latest) this.#status.set('done');
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const slug = error.problem?.type.split('/').pop() ?? '';
      const link = LINK_PROBLEMS[slug];
      if (link) return this.#moveTo(link, token, mine);
      if (error.status === 400 && error.fieldErrors.length > 0) return { fieldErrors: error.fieldErrors };
      if (isOutcomeUnknown(error)) {
        this.#unanswered = token;
        return this.#verify(token, error, mine);
      }
      // An earlier save of this link without an answer may have gone through.
      return { fieldErrors: [], message: token === this.#unanswered ? UNCONFIRMED : NOT_SAVED };
    }
  }

  /** A new sign-up link for the holder of a dead one (AC-16.2, AC-16.3). Answers with what can truly be said. */
  async sendNewLink(token: string): Promise<string> {
    try {
      await unwrap(resendEmailConfirmation({ body: { token } }));
      return LINK_REQUESTED;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 429) return `Too many requests. ${tryAgainIn(error.retryAfter)}`;
      if (error.status === 403 && !error.isCsrfRefusal) return STAFF_SIGNED_IN;
      // Busy says that nothing was done; no answer and other server errors don't (no read can tell).
      return isOutcomeUnknown(error) && !isBusy(error) ? RESEND_UNKNOWN : RESEND_FAILED;
    }
  }

  /**
   * A 401 says that the session this browser held is over (the interceptor has forgotten it): the check, which changes
   * nothing, is sent again without it.
   */
  async #look(token: string): Promise<LinkCheckResponse> {
    const call = async () => (await unwrap(checkLink({ body: { token } }))).data;
    return call().catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return call();
      throw error;
    });
  }

  /** A link that is now used says that the unanswered save happened. */
  async #verify(token: string, error: ApiError, mine: number): Promise<PasswordRefusal> {
    let state: LinkState;
    try {
      ({ state } = await readBack(error, () => this.#look(token)));
    } catch {
      return { fieldErrors: [], message: UNCONFIRMED };
    }
    return state === 'VALID' ? { fieldErrors: [], message: NOT_SAVED } : this.#moveTo(state, token, mine);
  }

  #moveTo(state: LinkState, token: string, mine: number): PasswordRefusal {
    const link = state === 'USED' && token === this.#unanswered ? 'maybe-saved' : state;
    if (mine === this.#latest) this.#status.set(link);
    return { link, fieldErrors: [] };
  }
}
