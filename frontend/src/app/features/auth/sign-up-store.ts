import { Service } from '@angular/core';
import { signUp } from '../../api/sdk.gen';
import type { FieldError, SignUpRequest } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';

export type SignUpRefusal =
  | { readonly kind: 'email-in-use' }
  /** Refused because someone is signed in, by another tab. */
  | { readonly kind: 'signed-in' }
  | { readonly kind: 'fields'; readonly fieldErrors: readonly FieldError[] }
  | { readonly kind: 'rate-limited'; readonly retryAfter: number | undefined }
  /** No answer or a server error. No read can tell: there is no session, and nothing lists sign-ups. */
  | { readonly kind: 'unknown' }
  /** The server says that nothing was done. */
  | { readonly kind: 'failed' };

/** Creating a customer account, and sending the same sign-up again (SCR-03). Provided by the page. */
@Service({ autoProvided: false })
export class SignUpStore {
  /** Null when the server accepted the sign-up, which it also does over the hourly email limit (AC-15.6). */
  async create(request: SignUpRequest): Promise<SignUpRefusal | null> {
    try {
      await unwrap(signUp({ body: request }));
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 409) return { kind: 'email-in-use' };
      if (error.status === 400 && error.fieldErrors.length > 0) {
        return { kind: 'fields', fieldErrors: error.fieldErrors };
      }
      if (error.status === 403 && !error.isCsrfRefusal) return { kind: 'signed-in' };
      if (error.status === 429) return { kind: 'rate-limited', retryAfter: error.retryAfter };
      return { kind: isOutcomeUnknown(error) && !isBusy(error) ? 'unknown' : 'failed' };
    }
  }
}
