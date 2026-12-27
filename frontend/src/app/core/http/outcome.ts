import { ApiError } from './api-error';

/**
 * One approach for every change whose answer can be lost. No answer, or a server error, does not say whether the change
 * happened (the response may have been dropped after the commit), so the caller reads back before saying anything.
 */

/** A change whose result is unknown: the request got no usable answer and reading back failed too. */
export class UnconfirmedChange extends Error {}

export function isOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  // A success whose body can't be read is an ApiError too: the server did something, and what is not known.
  const unreadable = error.status >= 200 && error.status < 300;
  return unreadable || error.status === 0 || error.status >= 500;
}

/** 503 `busy`: the server gave up waiting for a lock and says it changed nothing. Not an unknown outcome. */
export function isBusy(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && (error.problem?.type.endsWith('/busy') ?? false);
}

/**
 * Answers with what `read` finds, for the caller to judge whether the change happened. Rethrows `error` when it already
 * says that nothing was done, and throws {@link UnconfirmedChange} when the read fails.
 */
export async function readBack<T>(error: unknown, read: () => Promise<T>): Promise<T> {
  if (!isOutcomeUnknown(error)) throw error;
  try {
    return await read();
  } catch {
    throw new UnconfirmedChange();
  }
}
