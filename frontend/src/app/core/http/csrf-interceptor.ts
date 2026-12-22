import { HttpClient, HttpErrorResponse, HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, of, switchMap, throwError } from 'rxjs';
import { isCsrfProblem, toProblem } from './api-error';
import { CsrfToken } from './csrf-token';

const CSRF_URL = '/api/v1/auth/csrf';
const SAFE = ['GET', 'HEAD', 'OPTIONS'];
const HEADER = 'X-XSRF-TOKEN';

/**
 * Keeps the CSRF cookie and header in step (ADR-006):
 * - While there is no cookie, every other API call waits for one shared `/auth/csrf` request. Calls sent side by side
 *   without a cookie could each be given their own token, and the header then differ from the cookie.
 * - A change carries the header for the cookie as it is when the call is sent. Angular's own XSRF interceptor runs
 *   before this one, so it has not seen a token fetched here.
 * - A change refused with `csrf-token` was not executed: a new token is fetched and the call is sent once more. A
 *   second refusal reaches the caller.
 */
export const csrfInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  const token = inject(CsrfToken);
  if (req.url === CSRF_URL) return token.single(next(req));

  const http = inject(HttpClient);
  const change = !SAFE.includes(req.method);
  // A failed fetch is not reported here: the call itself then says what is wrong.
  const fetchIfMissing = (): Observable<unknown> =>
    token.value() ? of(null) : http.get(CSRF_URL).pipe(catchError(() => of(null)));
  const send = (sent: string | null): Observable<HttpEvent<unknown>> =>
    next(change && sent ? req.clone({ setHeaders: { [HEADER]: sent } }) : req);

  return fetchIfMissing().pipe(
    switchMap(() => {
      const sent = token.value();
      if (!change) return send(sent);
      return send(sent).pipe(
        catchError((refusal: unknown) => {
          if (!isCsrfRefusal(refusal)) return throwError(() => refusal);
          // Unless another call has replaced the refused token in the meantime.
          if (token.value() === sent) token.expire();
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
