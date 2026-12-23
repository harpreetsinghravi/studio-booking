import { Service, signal } from '@angular/core';
import { confirmEmail } from '../../api/sdk.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { tryAgainIn } from '../../shared/util/wait-minutes';

/** What the confirm-email page is showing (SCR-05). */
export type Confirmation =
  | 'checking'
  | 'confirmed'
  | 'already'
  | 'email-changed'
  | 'expired'
  | 'superseded'
  | 'used'
  | 'invalid'
  | 'staff'
  | 'too-many'
  | 'unavailable';

const LINK_PROBLEMS: Readonly<Record<string, Confirmation>> = {
  'link-expired': 'expired',
  'link-used': 'used',
  'link-superseded': 'superseded',
  'link-invalid': 'invalid',
};

/** Shape of an emailed token in the API contract (TokenRequest.token). */
const TOKEN = /^[A-Za-z0-9_-]{43,64}$/;

/** Uses an email-confirmation link (US-16). Provided by the page. The token lives in memory only (ADR-004). */
@Service({ autoProvided: false })
export class ConfirmEmailStore {
  readonly #status = signal<Confirmation>('checking');
  readonly #wait = signal('');
  /** Which use is the latest: the answer for a link that has been replaced meanwhile is dropped. */
  #latest = 0;

  readonly status = this.#status.asReadonly();
  /** "Try again in n minutes.", when the status is `too-many`. */
  readonly wait = this.#wait.asReadonly();

  async use(token: string | null): Promise<void> {
    const mine = ++this.#latest;
    if (!token || !TOKEN.test(token)) {
      this.#status.set('invalid');
      return;
    }
    this.#status.set('checking');
    let next: Confirmation;
    try {
      const { data } = await unwrap(confirmEmail({ body: { token } }));
      if (data.outcome === 'ALREADY_CONFIRMED') next = 'already';
      else next = data.purpose === 'CHANGE_EMAIL' ? 'email-changed' : 'confirmed';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const slug = error.problem?.type.split('/').pop() ?? '';
      next = LINK_PROBLEMS[slug] ?? (error.status === 400 ? 'invalid' : 'unavailable');
      // The server takes no confirmation from a signed-in staff member.
      if (error.status === 403 && !error.isCsrfRefusal) next = 'staff';
      if (error.status === 429) {
        next = 'too-many';
        this.#wait.set(tryAgainIn(error.retryAfter));
      }
    }
    if (mine === this.#latest) this.#status.set(next);
  }
}
