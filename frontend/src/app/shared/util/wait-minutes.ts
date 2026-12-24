/** A `Retry-After` in seconds as the sentence "Try again in n minutes." (15 when the server names no wait). */
export function tryAgainIn(retryAfter: number | undefined): string {
  const minutes = retryAfter === undefined ? 15 : Math.max(1, Math.ceil(retryAfter / 60));
  return `Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}
