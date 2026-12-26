import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import type { FieldError, ProblemDetail } from '../../api/types.gen';

/** Error thrown by {@link unwrap} for any non-2xx API response or network failure. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemDetail | null,
    /** Seconds from the `Retry-After` header, when the server sent one. */
    readonly retryAfter?: number,
  ) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
  }

  get fieldErrors(): FieldError[] {
    return this.problem?.errors ?? [];
  }

  /** A 403 for a missing or stale CSRF token says nothing about the session or the role: a retry can succeed. */
  get isCsrfRefusal(): boolean {
    return this.status === 403 && isCsrfProblem(this.problem);
  }

  /** 409: `X-Account-Id` is not the signed-in account, so nothing was changed (ADR-009). */
  get isDifferentAccount(): boolean {
    return this.status === 409 && (this.problem?.type.endsWith('/different-account') ?? false);
  }

  /**
   * The API's own 429, whose `Retry-After` says how long. The proxy's 429 carries no problem document, and says
   * nothing about the person's own limit (NFR-12).
   */
  get isRateLimited(): boolean {
    return this.status === 429 && (this.problem?.type.endsWith('/rate-limited') ?? false);
  }

  get correlationId(): string | undefined {
    return this.problem?.correlationId;
  }
}

type ApiResult<T> =
  | { data: T; error: undefined; response: HttpResponse<unknown> }
  | { data: undefined; error: unknown; response?: HttpErrorResponse };

/**
 * Awaits a generated SDK call (ADR-010) and returns its data and ETag,
 * or throws an {@link ApiError} carrying the HTTP status and RFC 9457 problem.
 */
export async function unwrap<R extends ApiResult<unknown>>(
  call: Promise<R>,
): Promise<{ data: Extract<R, { error: undefined }>['data']; etag: string | null }> {
  const result = await call;
  if (result.error === undefined && result.response instanceof HttpResponse) {
    return { data: result.data as Extract<R, { error: undefined }>['data'], etag: result.response.headers.get('ETag') };
  }
  const status = result.response?.status ?? 0;
  const headers = result.response?.headers;
  throw new ApiError(status, toProblem(result.error), retryAfterSeconds(headers?.get('Retry-After')));
}

export function isCsrfProblem(problem: ProblemDetail | null): boolean {
  return problem?.type.endsWith('csrf-token') ?? false;
}

/** `Retry-After` in its delta-seconds form (the API does not send the date form). */
function retryAfterSeconds(value: string | null | undefined): number | undefined {
  return value && /^\d+$/.test(value.trim()) ? Number(value) : undefined;
}

/** Extracts an RFC 9457 problem from an error body or an HttpErrorResponse (e.g. a failed httpResource). */
export function toProblem(error: unknown): ProblemDetail | null {
  const body = error instanceof HttpErrorResponse ? error.error : error;
  if (body && typeof body === 'object' && 'status' in body && 'title' in body) {
    // `type` may be left out, and then means "about:blank" (RFC 9457 §3.1.1), as in a proxy's own JSON answers: every
    // reader of a problem gets a string.
    const problem = body as ProblemDetail;
    return typeof problem.type === 'string' ? problem : { ...problem, type: 'about:blank' };
  }
  return null;
}
