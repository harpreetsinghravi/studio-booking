/** RULE-08: the waitlist closes this long before a class starts, in elapsed time. */
const CLOSES_BEFORE_START_MS = 2 * 3_600_000;

/**
 * When a class's waitlist closes, for places whose data carry only the start (My bookings, the roster). Where the class
 * itself has been read, its `promotionCutoff` says it.
 */
export function waitlistClosesAt(startAt: string): string {
  return new Date(Date.parse(startAt) - CLOSES_BEFORE_START_MS).toISOString();
}

/** From this moment on nobody is given a seat; a place still reads as waiting until the studio's closing run (3b). */
export function hasClosed(cutoff: string, now = Date.now()): boolean {
  return now >= Date.parse(cutoff);
}
