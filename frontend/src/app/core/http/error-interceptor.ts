import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';
import { toProblem } from './api-error';

/** Auth endpoints handle their own 401s (sign-in errors, start-up session check). */
const SELF_HANDLED = ['/api/v1/auth/login', '/api/v1/auth/me', '/api/v1/auth/csrf'];

/**
 * Cross-cutting HTTP error handling:
 * 401 → back to sign-in (keeping the return URL) · 403 → forbidden page ·
 * network/5xx → global notification with a support reference.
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
          auth.clear();
          void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        } else if (error.status === 403) {
          void router.navigateByUrl('/forbidden', { skipLocationChange: true });
        } else if (error.status === 0 || error.status >= 500) {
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
