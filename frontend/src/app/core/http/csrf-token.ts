import { DOCUMENT, Service, inject } from '@angular/core';
import { Observable, finalize, share } from 'rxjs';
import { getCsrfToken } from '../../api/sdk.gen';
import { unwrap } from './api-error';

const COOKIE = /(?:^|;\s*)XSRF-TOKEN=([^;]+)/;

/** The CSRF token as the browser holds it (`XSRF-TOKEN` cookie), and the one request for it that may be in flight. */
@Service()
export class CsrfToken {
  readonly #document = inject(DOCUMENT);
  #inFlight: Observable<unknown> | null = null;

  /** Read from the cookie each time: it rotates at sign-in and sign-out, also from other tabs. */
  value(): string | null {
    const match = COOKIE.exec(this.#document.cookie)?.[1];
    if (!match) return null;
    try {
      return decodeURIComponent(match);
    } catch {
      // A damaged cookie (e.g. `100%`) is no token: drop it, so that a new one is fetched.
      this.expire();
      return null;
    }
  }

  /** The token to hand over with a change that is bound to it (csrfInterceptor); fetched where there is none. */
  async held(): Promise<string | null> {
    if (!this.value()) await unwrap(getCsrfToken()).catch(() => undefined);
    return this.value();
  }

  /** Drops the cookie, so that the next fetch issues a new token that the page and the cookie jar agree on. */
  expire(): void {
    this.#document.cookie = 'XSRF-TOKEN=; Path=/; Max-Age=0';
  }

  /** Joins the token request already in flight, or starts `request`: two at once would set two different cookies. */
  single<T>(request: Observable<T>): Observable<T> {
    this.#inFlight ??= request.pipe(
      finalize(() => (this.#inFlight = null)),
      share(),
    );
    return this.#inFlight as Observable<T>;
  }
}
