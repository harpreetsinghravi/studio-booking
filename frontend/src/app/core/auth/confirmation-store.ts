import { Service } from '@angular/core';
import { resendEmailConfirmation } from '../../api/sdk.gen';
import { unwrap } from '../http/api-error';

/** A new confirmation link (AC-16.2, AC-16.3, AC-18.3). {@link injectResend} says what became of it. */
@Service()
export class ConfirmationStore {
  /** `token` is the link being replaced, for someone who is not signed in; without it the session says who asks. */
  async resend(token?: string): Promise<void> {
    await unwrap(resendEmailConfirmation(token ? { body: { token } } : {}));
  }
}
