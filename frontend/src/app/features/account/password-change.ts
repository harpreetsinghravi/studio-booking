import type { FieldError } from '../../api/types.gen';
import type { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import type { CsrfToken } from '../../core/http/csrf-token';
import { type LostAnswers, PASSWORD_CHANGE } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { type Wait, isLimit, waitOf } from './wait';

/** Whether a change of address that was waiting went with the old password (FR-25): 'maybe' where nobody could read. */
export type EmailCancelled = 'yes' | 'maybe' | 'no';

export type PasswordResult =
  | { readonly kind: 'changed'; readonly emailCancelled: EmailCancelled }
  /** `earlier`: a try got no answer, so the password typed as current may be the old one by now. */
  | { readonly kind: 'wrong-password'; readonly earlier: boolean }
  | { readonly kind: 'fields'; readonly errors: readonly FieldError[] }
  | ({ readonly kind: 'too-many'; readonly earlier: boolean } & Wait)
  | { readonly kind: 'busy' }
  | { readonly kind: 'failed' }
  /** No usable answer: changed or not, nobody knows. */
  | { readonly kind: 'unsure' }
  /** The page is another person's by now, or the session is over: nothing to say here. */
  | { readonly kind: 'gone' };

/** Said where the page was another person's by the time the change was accepted: nobody can say into which session. */
export const OTHER_PASSWORD_UNSURE = 'We couldn’t confirm whether the other account’s password was changed.';

/** What the change needs from the page it is on: whose it is, and the server's word on who is signed in. */
export interface PasswordPage {
  readonly lost: LostAnswers;
  readonly actions: ActionsUnderWay;
  readonly csrf: CsrfToken;
  /** Asks the server: false when the page is another person's (or nobody's) by now, null when it didn't say. */
  still(): Promise<boolean | null>;
  /** Whose session it is, read without the global handling of a 401. */
  session(): Promise<string | 'over' | null>;
  /** The session is over, or somebody else's: the page deals with it. */
  ended(): Promise<void>;
  refused(): Promise<void>;
  /** Accepted, but the page is another person's by now: said there, as unknown. */
  changedElsewhere(): void;
}

/**
 * Changing the signed-in person's password (US-35). The request names no account (AC-35.3), so who is signed in is asked
 * first: another account's form must not be sent into this session. The CSRF token is read before that question and
 * sent with the change, so that a sign-in between the two gets it refused (csrfInterceptor doesn't send it again).
 */
export async function changeOwnPassword(
  userId: string,
  page: PasswordPage,
  send: (headers: Record<string, string>) => Parameters<typeof unwrap>[0],
): Promise<PasswordResult> {
  const earlier = page.lost.has(userId, PASSWORD_CHANGE);
  const token = await page.csrf.held();
  const before = await page.still();
  if (before === false) return { kind: 'gone' };
  if (before === null) return { kind: earlier ? 'unsure' : 'failed' };
  try {
    await page.actions.during(async () => {
      const sent = await send(token ? { 'X-XSRF-TOKEN': token } : {});
      await unwrap(Promise.resolve(sent));
      // Only 204 says that it is changed: any other success is an answer nobody can read.
      if (sent.error !== undefined || sent.response?.status !== 204) throw new ApiError(200, null);
    });
    page.lost.set(userId, PASSWORD_CHANGE, false);
    if ((await page.still()) === false) {
      page.changedElsewhere();
      return { kind: 'gone' };
    }
    return { kind: 'changed', emailCancelled: 'no' };
  } catch (error) {
    const failed = error instanceof ApiError ? error : null;
    // Refused by the session check: the interceptor has taken the person to the signed-out page.
    if (failed?.status === 401) return { kind: 'gone' };
    if (isOutcomeUnknown(error) && !isBusy(error)) {
      // First, so that a session found gone from here on is explained (SCR-17): the lost answer may have held the
      // session's new cookie.
      page.lost.set(userId, PASSWORD_CHANGE, true);
      const who = await page.session();
      if (who === null || who === userId) return { kind: 'unsure' };
      await (who === 'over' ? page.ended() : page.refused());
      return { kind: 'gone' };
    }
    if ((await page.still()) === false) return { kind: 'gone' };
    if (failed?.status === 422 && failed.problem?.type.endsWith('/wrong-password')) {
      return { kind: 'wrong-password', earlier };
    }
    if (failed?.status === 400 && failed.fieldErrors.length > 0) return { kind: 'fields', errors: failed.fieldErrors };
    if (failed && isLimit(failed)) return { kind: 'too-many', earlier, ...waitOf(failed) };
    // An earlier try may have changed it: a refusal of this one does not say that it wasn't.
    if (earlier) return { kind: 'unsure' };
    return { kind: isBusy(error) ? 'busy' : 'failed' };
  }
}
