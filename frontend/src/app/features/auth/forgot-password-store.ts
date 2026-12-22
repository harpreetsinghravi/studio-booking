import { Service } from '@angular/core';
import { requestPasswordReset } from '../../api/sdk.gen';
import { unwrap } from '../../core/http/api-error';

/** Password-reset request (SCR-06). The answer is the same whether or not an account exists (AC-06.1, AC-06.2). */
@Service()
export class ForgotPasswordStore {
  /** Throws ApiError: 429 rate-limited, 400, 403 csrf-token, network or server failure. */
  async requestLink(email: string): Promise<void> {
    await unwrap(requestPasswordReset({ body: { email } }));
  }
}
