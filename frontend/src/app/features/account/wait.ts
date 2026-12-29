import type { ApiError } from '../../core/http/api-error';
import { formatStudioDate } from '../../shared/util/studio-date';
import { tryAgainIn } from '../../shared/util/wait-minutes';

/** How long the server says to wait before the next try. */
export interface Wait {
  readonly retryAfter?: number;
  readonly retryAt?: string;
}

/** The sign-in lock and the per-address limits: a 422 where a password was compared, otherwise a 423 or 429. */
export function isLimit(error: ApiError): boolean {
  const type = error.problem?.type ?? '';
  return error.status === 429 || type.endsWith('/sign-in-locked') || type.endsWith('/rate-limited');
}

export const waitOf = (error: ApiError): Wait => ({
  retryAfter: error.retryAfter,
  retryAt: error.problem?.retryAt ?? undefined,
});

export function tryAgain({ retryAfter, retryAt }: Wait): string {
  return retryAt && !Number.isNaN(Date.parse(retryAt))
    ? `Try again after ${formatStudioDate(retryAt, 'time')}.`
    : tryAgainIn(retryAfter);
}
