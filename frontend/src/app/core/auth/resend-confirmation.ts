import { inject } from '@angular/core';
import { tryAgainIn } from '../../shared/util/wait-minutes';
import { ApiError } from '../http/api-error';
import { isBusy, isOutcomeUnknown } from '../http/outcome';
import { AuthStore } from './auth-store';
import { ConfirmationStore } from './confirmation-store';

export type Resent =
  | { readonly kind: 'sent' }
  /** Signed in and no longer Unconfirmed: there was nothing to send. */
  | { readonly kind: 'confirmed' }
  /** The session ended: the signed-out page has taken over. */
  | { readonly kind: 'gone' }
  | { readonly kind: 'failed'; readonly message: string };

export const RESEND_UNKNOWN =
  'We couldn’t confirm whether the email was sent. Check your inbox and spam folder before you ask again.';
export const RESEND_FAILED = 'We couldn’t send the link. Try again in a moment.';

/** Asking for a new confirmation link, for the banner and the confirm-email page. Call from an injection context. */
export function injectResend(): (token?: string) => Promise<Resent> {
  const auth = inject(AuthStore);
  const store = inject(ConfirmationStore);
  return async (token) => {
    try {
      await store.resend(token);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 401) return { kind: 'gone' };
      return { kind: 'failed', message: refusal(error) };
    }
    // The answer is the same for an account that is already confirmed, so the session is asked.
    if (!token && auth.isAuthenticated()) {
      await auth.refresh();
      if (!auth.isUnconfirmed()) return { kind: 'confirmed' };
    }
    return { kind: 'sent' };
  };
}

function refusal(error: ApiError): string {
  if (error.status === 429) return `Too many requests. ${tryAgainIn(error.retryAfter)}`;
  // Busy says that nothing was done; no answer and other server errors don't (no read can tell).
  return isOutcomeUnknown(error) && !isBusy(error) ? RESEND_UNKNOWN : RESEND_FAILED;
}
