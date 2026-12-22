import { Service, computed, signal } from '@angular/core';
import { checkLink, setPasswordWithLink } from '../../api/sdk.gen';
import type { LinkPurpose, LinkState } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isOutcomeUnknown, readBack } from '../../core/http/outcome';

/** What the set-password page is showing. `done` follows a successful save. */
export type LinkStatus = 'idle' | 'checking' | LinkState | 'done' | 'maybe-saved' | 'unavailable';

const NOT_SAVED = 'We couldn’t save your password. Nothing was changed. Try again.';
const UNCONFIRMED =
  'We couldn’t confirm whether your password was saved. Try signing in. If that doesn’t work, try again.';

/** Problem slugs of a refused link (FR-13), mapped to the link states the page already knows. */
const LINK_PROBLEMS: Readonly<Record<string, LinkState>> = {
  'link-expired': 'EXPIRED',
  'link-used': 'USED',
  'link-superseded': 'SUPERSEDED',
  'link-invalid': 'INVALID',
};

/** Shape of an emailed token in the API contract (LinkCheckRequest.token). */
const TOKEN = /^[A-Za-z0-9_-]{43,64}$/;

export interface PasswordRefusal {
  /** Set when the page moves on from the form: the link changed state, or the save may have happened. */
  readonly link?: LinkStatus;
  /** Field errors by API field name (`newPassword`). */
  readonly fieldErrors: readonly { field: string; code: string; message: string }[];
  readonly message?: string;
}

/** Link check and password set for emailed links (SCR-07). The token lives in memory only (ADR-004). */
@Service()
export class SetPasswordStore {
  readonly #status = signal<LinkStatus>('idle');
  readonly #purpose = signal<LinkPurpose | null>(null);

  /** The token of a save that got no answer: "used" on a later try is then most likely that save. */
  #unanswered: string | null = null;

  readonly status = this.#status.asReadonly();
  readonly purpose = this.#purpose.asReadonly();
  readonly isStaffLink = computed(() => this.#purpose() === 'SET_PASSWORD');

  /** Posts the token to `/auth/link-checks`; a missing or malformed (e.g. truncated) token is answered INVALID without a request. */
  async check(token: string | null): Promise<void> {
    if (!token || !TOKEN.test(token)) {
      this.#purpose.set(null);
      this.#status.set('INVALID');
      return;
    }
    this.#status.set('checking');
    try {
      const { data } = await unwrap(checkLink({ body: { token } }));
      this.#purpose.set(data.purpose ?? null);
      // A confirmation link opened on this page is not usable here: treat as invalid.
      const usable = data.purpose === 'SET_PASSWORD' || data.purpose === 'RESET_PASSWORD';
      this.#status.set(data.state === 'VALID' && !usable ? 'INVALID' : data.state);
    } catch {
      this.#status.set('unavailable');
    }
  }

  /** Returns null on success, otherwise how the server refused. */
  async setPassword(token: string, newPassword: string): Promise<PasswordRefusal | null> {
    try {
      await unwrap(setPasswordWithLink({ body: { token, newPassword } }));
      this.#status.set('done');
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const slug = error.problem?.type.split('/').pop() ?? '';
      const link = LINK_PROBLEMS[slug];
      if (link) return this.#moveTo(link, token);
      if (error.status === 400 && error.fieldErrors.length > 0) return { fieldErrors: error.fieldErrors };
      if (isOutcomeUnknown(error)) {
        this.#unanswered = token;
        return this.#verify(token, error);
      }
      return { fieldErrors: [], message: NOT_SAVED };
    }
  }

  /** A link that is now used says that the unanswered save happened. */
  async #verify(token: string, error: ApiError): Promise<PasswordRefusal> {
    let state: LinkState;
    try {
      ({ state } = await readBack(error, async () => (await unwrap(checkLink({ body: { token } }))).data));
    } catch {
      return { fieldErrors: [], message: UNCONFIRMED };
    }
    return state === 'VALID' ? { fieldErrors: [], message: NOT_SAVED } : this.#moveTo(state, token);
  }

  #moveTo(state: LinkState, token: string): PasswordRefusal {
    const link = state === 'USED' && token === this.#unanswered ? 'maybe-saved' : state;
    this.#status.set(link);
    return { link, fieldErrors: [] };
  }
}
