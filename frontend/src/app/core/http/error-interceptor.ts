import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { ClosureResult } from '../auth/closure-result';
import { Notifier } from '../notifications/notifier';
import { isCsrfProblem, toProblem } from './api-error';

/** Auth endpoints handle their own errors (sign-in and sign-out refusals, start-up session check). */
const SELF_HANDLED = ['/api/v1/auth/login', '/api/v1/auth/logout', '/api/v1/auth/me', '/api/v1/auth/csrf'];

/**
 * Changes whose page or dialog reports a network or server failure itself (after checking what happened), so no
 * second, global message is shown. 401 and 403 are still handled here.
 */
const OWN_FAILURE =
  /^\/api\/v1\/(auth\/(password-resets|password-sets|password-change|link-checks|sign-up|email-confirmations(\/resend)?)|admin\/staff-accounts(\/[^/]+\/(role|deactivate))?|staff\/classes(\/[^/]+(\/(cancel|bookings|waitlist-entries))?)?|staff\/bookings\/[^/]+\/(cancel|attendance)|me\/bookings(\/[^/]+\/cancel)?|me\/waitlist-entries(\/[^/]+\/leave)?|me\/(profile|closure|email-change))$/;

/**
 * Refusals the page words itself: someone who is signed in by now signs up or asks for a new sign-up link, or another
 * account has signed in under a class page that was about to book or had read the last person's booking.
 */
const OWN_REFUSAL =
  /^\/api\/v1\/(auth\/(sign-up|password-change|email-confirmations(\/resend)?)|me\/(bookings(\/[^/]+(\/cancel)?)?|waitlist-entries(\/[^/]+(\/leave)?)?|class-states\/[^/]+|profile|closure|data-export|email-change))$/;

/**
 * Closing an account ends its session, so after a lost answer a 401 to the next try may mean that it worked: My account
 * says what is known (SCR-09).
 */
const OWN_SESSION_END = /^\/api\/v1\/me\/closure$/;

/**
 * The pages of an emailed link: a session that turns out to be over is forgotten, and the page stays with its link,
 * which is in memory only. The same request then works without the session.
 */
const LINK_PAGE_CALLS = /^\/api\/v1\/auth\/(link-checks|email-confirmations)$/;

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
  const closure = inject(ClosureResult);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && !SELF_HANDLED.some((url) => req.url.startsWith(url))) {
        if (error.status === 401 && auth.signedOutHere()) {
          // The end of this session is the sign-out's doing, and the sign-out leads on by itself.
          auth.noteRefusedWhileSigningOut();
        } else if (error.status === 401 && !OWN_SESSION_END.test(req.url)) {
          const hadSession = auth.isAuthenticated();
          auth.clear();
          if (LINK_PAGE_CALLS.test(req.url)) return throwError(() => error);
          // Where the end of this session may be an account's closing, the page that says so is on its way instead.
          if (!closure.outcome()) {
            void router.navigate([hadSession ? '/signed-out' : '/sign-in'], { queryParams: { return: router.url } });
          }
        } else if (error.status === 401) {
          // Left to the caller.
        } else if (error.status === 403 && !isCsrfProblem(toProblem(error)) && !OWN_REFUSAL.test(req.url)) {
          // The role may have changed in another tab: the shell must show who is signed in now.
          void auth.refresh().then(() =>
            auth.isAuthenticated()
              ? router.navigateByUrl(auth.isStaff() ? '/office/forbidden' : '/forbidden', {
                  skipLocationChange: true,
                })
              : router.navigate(['/signed-out'], { queryParams: { return: router.url } }),
          );
        } else if (req.method !== 'GET' && (error.status === 0 || error.status >= 500) && !OWN_FAILURE.test(req.url)) {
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
