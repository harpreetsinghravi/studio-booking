/** A `Retry-After` in seconds as the sentence "Try again in n minutes." (15 when the server names no wait). */
export function tryAgainIn(retryAfter: number | undefined): string {
  const minutes = retryAfter === undefined ? 15 : Math.max(1, Math.ceil(retryAfter / 60));
  return `Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/** The wait of the booking and joining limits (SCR-02): "12 minutes", over an hour "about 3 hours"; 15 minutes if unnamed. */
export function waitInWords(retryAfter: number | undefined): string {
  if (retryAfter !== undefined && retryAfter > 3600) return `about ${Math.ceil(retryAfter / 3600)} hours`;
  const minutes = retryAfter === undefined ? 15 : Math.max(1, Math.ceil(retryAfter / 60));
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
