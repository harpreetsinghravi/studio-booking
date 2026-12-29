import { HttpClient, HttpErrorResponse, HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, of, switchMap, throwError } from 'rxjs';
import { isCsrfProblem, toProblem } from './api-error';
import { CsrfToken } from './csrf-token';

const CSRF_URL = '/api/v1/auth/csrf';
const SAFE = ['GET', 'HEAD', 'OPTIONS'];
const HEADER = 'X-XSRF-TOKEN';
/**
 * Changes whose request names no account: the caller reads the token before it asks who is signed in and hands it over.
 * It is sent as it is, so that a sign-in in between (which rotates the token) gets the change refused, and never twice.
 */
const BOUND = /^\/api\/v1\/auth\/password-change$/;

/**
 * Keeps the CSRF cookie and header in step (ADR-006):
 * - While there is no cookie, every other API call waits for one shared `/auth/csrf` request. Calls sent side by side
 *   without a cookie could each be given their own token, and the header then differ from the cookie.
 * - A change carries the header for the cookie as it is when the call is sent. This replaces Angular's XSRF
 *   interceptor, which is switched off in app.config.
 * - A change refused with `csrf-token` was not executed: a new token is fetched and the call is sent once more. A
 *   second refusal reaches the caller. The exception is a bound change (BOUND): the first refusal reaches the caller,
 *   which asks who is signed in before anything is sent again.
 */
export const csrfInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  const token = inject(CsrfToken);
  if (req.url === CSRF_URL) return token.single(next(req));

  const http = inject(HttpClient);
  const change = !SAFE.includes(req.method);
  const bound = BOUND.test(req.url);
  const handed = bound ? req.headers.get(HEADER) : null;
  // A failed fetch is not reported here: the call itself then says what is wrong.
  const fetchIfMissing = (): Observable<unknown> =>
    token.value() ? of(null) : http.get(CSRF_URL).pipe(catchError(() => of(null)));
  const send = (sent: string | null): Observable<HttpEvent<unknown>> =>
    next(change && sent && !handed ? req.clone({ setHeaders: { [HEADER]: sent } }) : req);

  return fetchIfMissing().pipe(
    switchMap(() => {
      const sent = handed ?? token.value();
      if (!change) return send(sent);
      return send(sent).pipe(
        catchError((refusal: unknown) => {
          if (!isCsrfRefusal(refusal)) return throwError(() => refusal);
          // Unless another call has replaced the refused token in the meantime.
          if (token.value() === sent) token.expire();
          if (bound) return throwError(() => refusal);
          return fetchIfMissing().pipe(
            switchMap(() => {
              const fresh = token.value();
              return fresh ? send(fresh) : throwError(() => refusal);
            }),
          );
        }),
      );
    }),
  );
};

function isCsrfRefusal(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 403 && isCsrfProblem(toProblem(error));
}
