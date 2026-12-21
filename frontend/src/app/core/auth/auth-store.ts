import { Service, computed, signal } from '@angular/core';
import { getCsrfToken, getCurrentUser, login, logout } from '../../api/sdk.gen';
import type { CurrentUser, LoginRequest, Role } from '../../api/types.gen';
import { ApiError, unwrap } from '../http/api-error';

/** Session state of the signed-in user (session cookie + CSRF, ADR-006). */
@Service()
export class AuthStore {
  readonly #user = signal<CurrentUser | null>(null);

  readonly user = this.#user.asReadonly();
  readonly isAuthenticated = computed(() => this.#user() !== null);

  hasRole(role: Role): boolean {
    return this.#user()?.roles.includes(role) ?? false;
  }

  /** Called once at start-up: obtains the CSRF cookie and restores an existing session. */
  async init(): Promise<void> {
    try {
      await unwrap(getCsrfToken());
      const { data } = await unwrap(getCurrentUser());
      this.#user.set(data);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        console.error('Session check failed', error);
      }
      this.#user.set(null);
    }
  }

  /** Throws ApiError (401 wrong credentials, 423 locked, 400 validation). */
  async signIn(credentials: LoginRequest): Promise<void> {
    const { data } = await unwrap(login({ body: credentials }));
    this.#user.set(data);
    await unwrap(getCsrfToken()); // the token rotates on authentication
  }

  async signOut(): Promise<void> {
    try {
      await unwrap(logout());
    } finally {
      this.#user.set(null);
      await unwrap(getCsrfToken()).catch(() => undefined);
    }
  }

  /** Local reset after the server reports the session has ended. */
  clear(): void {
    this.#user.set(null);
  }
}
