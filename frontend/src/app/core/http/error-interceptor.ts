import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';
import { isCsrfProblem, toProblem } from './api-error';

/** Auth endpoints handle their own errors (sign-in and sign-out refusals, start-up session check). */
const SELF_HANDLED = ['/api/v1/auth/login', '/api/v1/auth/logout', '/api/v1/auth/me', '/api/v1/auth/csrf'];

/**
 * Cross-cutting HTTP error handling:
 * 401 → signed-out page when a session had been open, otherwise sign-in (both keep the return path, AC-02.6) ·
 * 403 → session re-read, then the access-refused page (a missing CSRF token is left to the caller) ·
 * network/5xx on a change → global notification with a support reference (reads show their own error state, G5).
 * 400/404/409/412/422 pass through to the caller (forms and pages handle them).
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const auth = inject(AuthStore);
  const notifier = inject(Notifier);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && !SELF_HANDLED.some((url) => req.url.startsWith(url))) {
        if (error.status === 401) {
          const hadSession = auth.isAuthenticated();
          auth.clear();
          void router.navigate([hadSession ? '/signed-out' : '/sign-in'], { queryParams: { return: router.url } });
        } else if (error.status === 403 && !isCsrfProblem(toProblem(error))) {
          // The role may have changed in another tab: the shell must show who is signed in now.
          void auth.refresh().then(() =>
            auth.isAuthenticated()
              ? router.navigateByUrl(auth.isStaff() ? '/office/forbidden' : '/forbidden', {
                  skipLocationChange: true,
                })
              : router.navigate(['/signed-out'], { queryParams: { return: router.url } }),
          );
        } else if (req.method !== 'GET' && (error.status === 0 || error.status >= 500)) {
          const reference = toProblem(error)?.correlationId;
          notifier.error(
            error.status === 0
              ? 'Can’t reach the server. Check your connection and try again.'
              : `Something went wrong on our side. Try again in a moment.${reference ? ` Reference: ${reference}` : ''}`,
          );
        }
      }
      return throwError(() => error);
    }),
  );
};
