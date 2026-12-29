import { Service, computed, inject, signal } from '@angular/core';
import { getCsrfToken, getCurrentUser, login, logout } from '../../api/sdk.gen';
import type { CurrentUser, LoginRequest, Role } from '../../api/types.gen';
import { ApiError, unwrap } from '../http/api-error';
import { CLOSURE_CHANGE, LostAnswers, PASSWORD_CHANGE } from '../http/lost-answers';
import { isOutcomeUnknown } from '../http/outcome';
import { ActionsUnderWay } from './actions-under-way';
import { ClosureResult } from './closure-result';

/** No usable answer to the sign-out, nor to the question whether the session is over: nobody knows. */
export class SignOutUnconfirmed extends Error {}

/** Session state of the signed-in user (session cookie + CSRF, ADR-006). */
@Service()
export class AuthStore {
  readonly #user = signal<CurrentUser | null>(null, { equal: sameUser });
  /** Counts what this tab has done to the session, so that a re-read that comes late changes nothing. */
  #changes = 0;

  readonly #outage = signal<'offline' | 'error' | null>(null);

  /** Set when the start-up session check could not be answered: that is not the same as being signed out. */
  readonly outage = this.#outage.asReadonly();
  readonly #actions = inject(ActionsUnderWay);
  readonly #endedDuringAction = signal(false);
  /** The session that last ended did so while a booking, a cancellation, a joining or a leaving was under way. */
  readonly endedDuringAction = this.#endedDuringAction.asReadonly();
  #ended: ((userId: string) => void) | null = null;
  readonly #lost = inject(LostAnswers);
  readonly #closure = inject(ClosureResult);
  readonly #closureDoubted = signal(false);
  readonly #passwordDoubted = signal(false);
  /**
   * The session that last ended did so with an account closure sent and not answered for: closing ends it, so nothing
   * may say "you've been signed out" as if that were all (OI-Q15). Known here, so that every page hears of it.
   */
  readonly closureDoubted = this.#closureDoubted.asReadonly();
  /** The same with a change of password: it may be the new one that signs in (SCR-17). */
  readonly passwordDoubted = this.#passwordDoubted.asReadonly();
  readonly #signedOutHere = signal(false);
  /**
   * The person is signing out, or has just done so, in this tab: a page that leaves for "You've been signed out" when
   * the session ends stays where it is, because the sign-out leads on by itself.
   */
  readonly signedOutHere = this.#signedOutHere.asReadonly();
  /** A request was refused with 401 while this tab was signing out: a sign-out that then fails reads the session. */
  #refusedWhileSigningOut = false;
  readonly #identityUnread = signal(false);
  /**
   * The session named somebody else and then nobody could say who. Until a read of it succeeds, `user` may not be the
   * person a request would be made as, so nobody is named and no other back-office page is opened.
   */
  readonly identityUnread = this.#identityUnread.asReadonly();
  readonly user = this.#user.asReadonly();
  readonly isAuthenticated = computed(() => this.#user() !== null);
  /** Teacher or admin: the back-office area. UX only; the API enforces access (FR-81). */
  readonly isStaff = computed(() => {
    const role = this.#user()?.role;
    return role === 'TEACHER' || role === 'ADMIN';
  });
  readonly isCustomer = computed(() => this.#user()?.role === 'CUSTOMER');
  /** Where this person lands after signing in (navigation.md §2, SCR-04). */
  readonly homeUrl = computed(() => {
    if (this.isStaff()) return '/office/classes';
    return this.isCustomer() ? '/my/bookings' : '/';
  });

  /**
   * `handler` is told, at once and before anything leaves the page, that an open session has ended other than by
   * signing out here: a 401 to a request, or a re-read that finds nobody. One page at a time; call the result to stop.
   */
  whenSessionEnds(handler: (userId: string) => void): () => void {
    this.#ended = handler;
    return () => {
      if (this.#ended === handler) this.#ended = null;
    };
  }

  noteIdentityUnread(): void {
    if (this.#user()) this.#identityUnread.set(true);
  }

  noteRefusedWhileSigningOut(): void {
    this.#refusedWhileSigningOut = true;
  }

  hasRole(role: Role): boolean {
    return this.#user()?.role === role;
  }

  /**
   * Called once at start-up: obtains the CSRF cookie and restores an existing session. Other API calls made meanwhile
   * wait for the cookie (csrfInterceptor).
   */
  async init(): Promise<void> {
    try {
      await unwrap(getCsrfToken());
      const { data } = await unwrap(getCurrentUser());
      this.#found(data);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        console.error('Session check failed', error);
        this.#outage.set(error instanceof ApiError && error.status === 0 ? 'offline' : 'error');
      }
      this.#user.set(null);
    }
  }

  /**
   * Re-reads who is signed in, e.g. after a refusal that suggests the session changed in another tab, or when this tab
   * comes back. An answer that arrives after this tab signed in or out meanwhile is dropped. False when the server
   * didn't say who is signed in.
   */
  async refresh(): Promise<boolean> {
    const before = this.#changes;
    try {
      const { data } = await unwrap(getCurrentUser());
      if (before === this.#changes) this.#found(data);
      return true;
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401;
      if (signedOut && before === this.#changes) this.#end();
      return signedOut;
    }
  }

  /**
   * Throws ApiError (401 invalid-credentials, 423 sign-in-locked with retryAt, 429 rate-limited, 503 busy, 400).
   * After no answer or a server error the session is read back before this counts as failed; nothing is sent again.
   */
  async signIn(credentials: LoginRequest): Promise<void> {
    try {
      const { data } = await unwrap(login({ body: credentials }));
      this.#set(data);
    } catch (error) {
      if (!isOutcomeUnknown(error)) throw error;
      const found = await unwrap(getCurrentUser()).catch(() => null);
      if (found?.data.email.toLowerCase() !== credentials.email.trim().toLowerCase()) throw error;
      this.#set(found.data);
    }
    // The token rotates on authentication. Signed in already, so a failure here must not read as a failed sign-in.
    await this.refreshCsrfToken();
  }

  /**
   * Ends the session. The local state is cleared only when the server confirms it is over (2xx, or 401: there was no
   * session left). After no answer or a server error the session is read back: it may be over all the same. Otherwise
   * throws: the session cookie still works, so the person must stay visibly signed in. Throws
   * {@link SignOutUnconfirmed} when the read gets no answer either (S4).
   */
  async signOut(): Promise<void> {
    this.#signedOutHere.set(true);
    this.#refusedWhileSigningOut = false;
    try {
      await unwrap(logout());
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        await this.refreshCsrfToken(); // a stale token is one cause: the next attempt then succeeds
        const inDoubt = isOutcomeUnknown(error) || this.#refusedWhileSigningOut;
        const answered = !inDoubt || (await this.refresh());
        if (!answered || this.isAuthenticated()) {
          this.#signedOutHere.set(false);
          throw answered ? error : new SignOutUnconfirmed();
        }
      }
    }
    this.#set(null);
    await this.refreshCsrfToken();
  }

  /** Best effort: a missing token is also fetched before the next state-changing call (csrfInterceptor). */
  async refreshCsrfToken(): Promise<void> {
    await unwrap(getCsrfToken()).catch(() => undefined);
  }

  /** Local reset after the server reports the session has ended. */
  clear(): void {
    const user = this.#user();
    this.#noteEnd();
    this.#set(null);
    if (user) this.#ended?.(user.id);
  }

  #end(): void {
    const user = this.#user();
    this.#noteEnd();
    this.#identityUnread.set(false);
    this.#user.set(null);
    if (user) this.#ended?.(user.id);
  }

  /**
   * The one rule for the doubts: one starts when a session that was open ends while a change of that person's that ends
   * sessions is unanswered (#noteEnd), and ends when somebody is found signed in, however (here). So the next end is
   * judged afresh, and is said again where the change is still unanswered.
   */
  #found(user: CurrentUser): void {
    this.#signedOutHere.set(false);
    this.#identityUnread.set(false);
    this.#endedDuringAction.set(false);
    this.#closureDoubted.set(false);
    this.#passwordDoubted.set(false);
    this.#user.set(user);
  }

  /** Asked only of a session that was open: a second sign of the same end changes nothing. */
  #noteEnd(): void {
    const user = this.#user();
    if (!user) return;
    this.#endedDuringAction.set(this.#actions.any);
    this.#passwordDoubted.set(this.#lost.has(user.id, PASSWORD_CHANGE));
    const closure = this.#lost.has(user.id, CLOSURE_CHANGE);
    this.#closureDoubted.set(closure);
    // At once: whoever is about to leave for the signed-out page must see that another one is due.
    if (closure) this.#closure.set('unsure');
  }

  #set(user: CurrentUser | null): void {
    this.#changes++;
    if (user) return this.#found(user);
    this.#identityUnread.set(false);
    this.#user.set(null);
  }
}

function sameUser(a: CurrentUser | null, b: CurrentUser | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
