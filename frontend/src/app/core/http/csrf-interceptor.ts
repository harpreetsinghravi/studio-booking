import { HttpClient, HttpInterceptorFn } from '@angular/common/http';
import { DOCUMENT, inject } from '@angular/core';
import { catchError, of, switchMap } from 'rxjs';

const SAFE = ['GET', 'HEAD', 'OPTIONS'];
const COOKIE = /(?:^|;\s*)XSRF-TOKEN=([^;]+)/;
const HEADER = 'X-XSRF-TOKEN';

/**
 * A state-changing call without the CSRF cookie would be refused, so fetch a token first (e.g. the refresh after
 * sign-in failed, or the cookie was removed). Angular's own XSRF interceptor runs before this one and has found no
 * cookie, so the header is set here.
 */
export const csrfInterceptor: HttpInterceptorFn = (req, next) => {
  const document = inject(DOCUMENT);
  if (SAFE.includes(req.method) || !req.url.startsWith('/api/') || COOKIE.test(document.cookie)) return next(req);
  return inject(HttpClient)
    .get('/api/v1/auth/csrf')
    .pipe(
      catchError(() => of(null)), // the call itself then reports what is wrong
      switchMap(() => {
        const token = COOKIE.exec(document.cookie)?.[1];
        return next(token ? req.clone({ setHeaders: { [HEADER]: decodeURIComponent(token) } }) : req);
      }),
    );
};
