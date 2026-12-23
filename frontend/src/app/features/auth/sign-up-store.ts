import { Service } from '@angular/core';
import { signUp } from '../../api/sdk.gen';
import type { FieldError, SignUpRequest } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { tryAgainIn } from '../../shared/util/wait-minutes';

export type SignUpRefusal =
  | { readonly kind: 'email-in-use'; readonly maybeOwn: boolean }
  /** Refused because someone is signed in, by another tab. */
  | { readonly kind: 'signed-in' }
  | { readonly kind: 'fields'; readonly fieldErrors: readonly FieldError[] }
  | { readonly kind: 'failed'; readonly message: string };

export const NOT_CREATED = 'We couldn’t create your account. Nothing was saved. Try again in a moment.';
/** No read can tell: there is no session, and asking by signing in would sign the person in. */
export const UNKNOWN =
  'We couldn’t confirm whether your account was created. Check your email for a link from us. If none arrives, try again.';

/** Creating a customer account (SCR-03). Provided by the page. */
@Service({ autoProvided: false })
export class SignUpStore {
  /** Addresses whose request got no usable answer: "already exists" for one of these may be that request. */
  readonly #unanswered = new Set<string>();

  /** Null when the account was created. */
  async create(request: SignUpRequest): Promise<SignUpRefusal | null> {
    const address = request.email.toLowerCase();
    try {
      await unwrap(signUp({ body: request }));
      this.#unanswered.delete(address);
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 409) return { kind: 'email-in-use', maybeOwn: this.#unanswered.has(address) };
      if (error.status === 400 && error.fieldErrors.length > 0) {
        return { kind: 'fields', fieldErrors: error.fieldErrors };
      }
      if (error.status === 403 && !error.isCsrfRefusal) return { kind: 'signed-in' };
      if (error.status === 429) {
        return { kind: 'failed', message: `Too many attempts. ${tryAgainIn(error.retryAfter)}` };
      }
      if (isOutcomeUnknown(error) && !isBusy(error)) {
        this.#unanswered.add(address);
        return { kind: 'failed', message: UNKNOWN };
      }
      return { kind: 'failed', message: NOT_CREATED };
    }
  }
}
