import { DOCUMENT, Service, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  closeMyAccount,
  downloadMyData,
  getCurrentUser,
  getMyProfile,
  listMyBookingItems,
  updateMyProfile,
} from '../../api/sdk.gen';
import type { CurrentUser, FieldError, MyDataExport, MyProfile, UpdateMyProfileRequest } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { saveFile } from '../../shared/util/save-file';

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface AccountSession {
  readonly user: Signal<CurrentUser | null>;
  readonly isCustomer: Signal<boolean>;
  refresh(): Promise<boolean>;
  /** The server has said that the session is over. */
  clear(): void;
}

export interface Loaded {
  readonly profile: MyProfile;
  readonly etag: string;
}

/** What is still ahead and would be given up by closing; null where it couldn't be counted. */
export interface Ahead {
  readonly bookings: number;
  readonly places: number;
}

export interface AccountView {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly loaded: Loaded | null;
  readonly ahead: Ahead | null;
  readonly reference?: string;
}

/**
 * Another account was found signed in, or the server refused a change as not this account's. `same`: it turned out to
 * be the same person after all.
 */
export interface Switched {
  readonly same: boolean;
  readonly about: string;
}

export type SaveResult =
  /** `checked`: no answer came back at first, and the saved record was read. */
  | { readonly kind: 'saved'; readonly checked?: boolean }
  /** The record already holds what was typed, and nothing says that this press saved it. */
  | { readonly kind: 'already' }
  /** Changed somewhere else: `previous` is what this page had. */
  | { readonly kind: 'changed'; readonly previous: MyProfile; readonly current: MyProfile }
  | { readonly kind: 'fields'; readonly errors: readonly FieldError[] }
  | { readonly kind: 'busy' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'unsure' }
  /** The page is another person's by now, or left: nothing to say here. */
  | { readonly kind: 'gone' };

export type DownloadResult =
  | { readonly kind: 'done'; readonly name: string; readonly bytes: number }
  | { readonly kind: 'failed'; readonly offline: boolean; readonly reference?: string }
  | { readonly kind: 'gone' };

export type CloseResult =
  | { readonly kind: 'closed' }
  | { readonly kind: 'wrong-password' }
  | { readonly kind: 'too-many'; readonly retryAfter?: number; readonly retryAt?: string }
  | { readonly kind: 'busy' }
  | { readonly kind: 'failed' }
  /** No usable answer, and the session is still there, or nothing could be read: closed or not, nobody knows. */
  | { readonly kind: 'unsure'; readonly signedIn: boolean }
  /** No usable answer, and the session is gone, which closing does. */
  | { readonly kind: 'maybe' }
  | { readonly kind: 'gone' };

export const NOTHING_CHANGED = 'Nothing was changed.';
const PROFILE = 'account profile';
const CLOSURE = 'account closure';
const FILE_NAME = /filename="?(studio-booking-my-data-\d{4}-\d{2}-\d{2}\.json)"?/;
const LOADING: AccountView = { status: 'loading', loaded: null, ahead: null };

/** What the sections of the page are handed. */
export type MyAccount = ReturnType<MyAccountStore['open']>;

/**
 * The signed-in customer's own account (SCR-09: US-25, US-36, US-37). Provided by the page. Everything it holds, and
 * everything it sends, belongs to the account it was loaded for (ADR-009).
 */
@Service({ autoProvided: false })
export class MyAccountStore {
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);
  readonly #document = inject(DOCUMENT);
  readonly #router = inject(Router);

  /** Call from an injection context. */
  open(session: AccountSession) {
    const userId = computed(() => (session.isCustomer() ? (session.user()?.id ?? null) : null));
    const view = signal<AccountView>(LOADING);
    const switched = signal<Switched | null>(null);
    /** Counts the accounts and loads the page has had: the forms are made anew for each. */
    const generation = signal(0);
    let owner: string | null = null;
    let reads = 0;

    const readProfile = async (): Promise<Loaded> => {
      const { data, etag } = await unwrap(getMyProfile());
      // A success that holds something else than a profile can't be used.
      if (!isProfile(data) || !etag) throw new ApiError(200, null);
      return { profile: data, etag };
    };

    const readAhead = async (): Promise<Ahead | null> => {
      try {
        const { data } = await unwrap(listMyBookingItems({ query: { scope: 'UPCOMING', page: 0, size: 100 } }));
        if (data.page.totalPages > 1) return null;
        const bookings = data.content.filter((item) => item.booking?.status === 'CONFIRMED').length;
        const places = data.content.filter((item) => item.waitlistEntry?.status === 'WAITING').length;
        return { bookings, places };
      } catch {
        return null;
      }
    };

    /** Drops everything of the account on screen and reads the one that is signed in now. */
    const load = async (): Promise<void> => {
      const user = owner;
      if (!user) return;
      const read = ++reads;
      view.set(LOADING);
      try {
        const loaded = await readProfile();
        const ahead = await readAhead();
        // The server is asked who is signed in after the reads, as another tab may have changed it (ADR-009).
        const answered = await session.refresh();
        if (read !== reads) return;
        if (!answered) view.set({ ...LOADING, status: 'failed' });
        else if (userId() !== user) follow(userId());
        else if (loaded.profile.id !== user) view.set({ ...LOADING, status: 'failed' });
        else view.set({ status: 'ready', loaded, ahead });
      } catch (error) {
        if (read !== reads) return;
        const reference = error instanceof ApiError ? error.correlationId : undefined;
        view.set({ ...LOADING, status: 'failed', reference });
      }
    };

    /** Signed out, or not a customer any more: the page leaves, and nothing more is read. */
    const follow = (user: string | null): void => {
      if (user === owner) return;
      const before = owner;
      owner = user;
      reads++;
      generation.update((value) => value + 1);
      view.set(LOADING);
      if (before && user) switched.set({ same: false, about: NOTHING_CHANGED });
      void load();
    };

    effect(() => {
      const user = userId();
      untracked(() => follow(user));
    });

    /** Whether the page is still `user`'s, after asking the server. Null when it didn't say. */
    const still = async (user: string): Promise<boolean | null> => {
      if (owner !== user) return false;
      const answered = await session.refresh();
      follow(userId());
      if (owner !== user) return false;
      return answered ? true : null;
    };

    /**
     * The server refused a change as not the signed-in account's (409 `different-account`): the page and everything
     * typed go, and the server is asked who is signed in. `about` says what this means for the other account.
     */
    const refused = async (user: string, about: string, same = `${NOTHING_CHANGED} Try again.`): Promise<void> => {
      const answered = await session.refresh();
      if (!answered) {
        // Nobody can be named, so no form is offered: whoever's it would be is not known.
        reads++;
        owner = null;
        generation.update((value) => value + 1);
        view.set({ ...LOADING, status: 'failed' });
        return;
      }
      follow(userId());
      if (!owner) return;
      if (owner !== user) switched.set({ same: false, about });
      else {
        switched.set({ same: true, about: same });
        generation.update((value) => value + 1);
        await load();
      }
    };

    /** The page turned out to be another account's without a change being refused. */
    const movedOn = (about: string): void => {
      const now = switched();
      if (now && !now.same && owner) switched.set({ same: false, about });
    };

    const isOver = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

    const save = async (request: UpdateMyProfileRequest, base: Loaded): Promise<SaveResult> => {
      const user = base.profile.id;
      if (owner !== user) return { kind: 'gone' };
      const changes = !shows(base.profile, request);
      const keep = (loaded: Loaded) => view.update((value) => ({ ...value, loaded }));
      try {
        const answer = await unwrap(
          updateMyProfile({ headers: { 'X-Account-Id': user, 'If-Match': base.etag }, body: request }),
        );
        if (!isProfile(answer.data) || !answer.etag) throw new ApiError(200, null);
        this.#lostAnswers.set(user, PROFILE, false);
        if ((await still(user)) === false) {
          movedOn(NOTHING_UNSURE.saved);
          return { kind: 'gone' };
        }
        keep({ profile: answer.data, etag: answer.etag });
        return { kind: 'saved' };
      } catch (error) {
        if (isOver(error)) return { kind: 'gone' };
        const unknown = isOutcomeUnknown(error) && !isBusy(error);
        if (error instanceof ApiError && error.isDifferentAccount) {
          await refused(user, NOTHING_CHANGED);
          return { kind: 'gone' };
        }
        if (unknown || (error instanceof ApiError && error.status === 412)) {
          let current: Loaded | null = null;
          try {
            current = await readProfile();
          } catch (failure) {
            if (isOver(failure)) return { kind: 'gone' };
          }
          if ((await still(user)) === false || (current && current.profile.id !== user)) {
            movedOn(NOTHING_UNSURE.save);
            return { kind: 'gone' };
          }
          if (!current) {
            this.#lostAnswers.set(user, PROFILE, true);
            return { kind: 'unsure' };
          }
          keep(current);
          if (shows(current.profile, request)) {
            this.#lostAnswers.set(user, PROFILE, false);
            // A new version that holds what was sent, and differs from before, is this request's work.
            return unknown && changes && current.etag !== base.etag
              ? { kind: 'saved', checked: true }
              : { kind: 'already' };
          }
          if (current.etag !== base.etag) return { kind: 'changed', previous: base.profile, current: current.profile };
          this.#lostAnswers.set(user, PROFILE, true);
          return { kind: 'unsure' };
        }
        if ((await still(user)) === false) {
          movedOn(NOTHING_CHANGED);
          return { kind: 'gone' };
        }
        // An earlier try may still land: a refusal of this one does not say that nothing was saved.
        if (this.#lostAnswers.has(user, PROFILE)) return { kind: 'unsure' };
        if (error instanceof ApiError && error.status === 400 && error.fieldErrors.length > 0) {
          return { kind: 'fields', errors: error.fieldErrors };
        }
        return { kind: isBusy(error) ? 'busy' : 'failed' };
      }
    };

    const download = async (): Promise<DownloadResult> => {
      const user = owner;
      if (!user) return { kind: 'gone' };
      const NOTHING = 'Nothing was downloaded.';
      try {
        const { data, response } = await downloadMyDataAnswer();
        const now = await still(user);
        if (now === null) return { kind: 'failed', offline: false };
        if (!now) {
          movedOn(NOTHING);
          return { kind: 'gone' };
        }
        // The file is this account's, whoever was signed in while it was made.
        if (data.account.id !== user) {
          await refused(user, NOTHING, `${NOTHING} Try again.`);
          return { kind: 'gone' };
        }
        const name = FILE_NAME.exec(response)?.[1] ?? 'studio-booking-my-data.json';
        const bytes = saveFile(this.#document, name, JSON.stringify(data, null, 2));
        return { kind: 'done', name, bytes };
      } catch (error) {
        if (isOver(error)) return { kind: 'gone' };
        if ((await still(user)) === false) {
          movedOn(NOTHING);
          return { kind: 'gone' };
        }
        const failed = error instanceof ApiError ? error : null;
        return { kind: 'failed', offline: failed?.status === 0, reference: failed?.correlationId };
      }
    };

    /** The export and its `Content-Disposition`. An answer that isn't an export is a failure. */
    const downloadMyDataAnswer = async (): Promise<{ data: MyDataExport; response: string }> => {
      const result = await downloadMyData();
      const disposition = result.error === undefined ? result.response.headers.get('Content-Disposition') : null;
      const { data } = await unwrap(Promise.resolve(result));
      if (!(data as Partial<MyDataExport> | null)?.account?.id) throw new ApiError(200, null);
      return { data, response: disposition ?? '' };
    };

    const close = async (password: string, user: string): Promise<CloseResult> => {
      if (owner !== user) return { kind: 'gone' };
      const unconfirmed = 'We couldn’t confirm whether the other account was closed.';
      return this.#actions.during(async (): Promise<CloseResult> => {
        try {
          await unwrap(closeMyAccount({ headers: { 'X-Account-Id': user }, body: { password } }));
          // Nothing may follow the session's end here: it is this account's, and it is closed.
          owner = null;
          reads++;
          this.#lostAnswers.set(user, CLOSURE, false);
          return { kind: 'closed' };
        } catch (error) {
          const doubted = this.#lostAnswers.has(user, CLOSURE);
          if (isOver(error)) {
            if (doubted) {
              owner = null;
              return { kind: 'maybe' };
            }
            session.clear();
            await this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/account' } });
            return { kind: 'gone' };
          }
          if (error instanceof ApiError && error.isDifferentAccount) {
            await refused(user, NOTHING_CHANGED);
            return { kind: 'gone' };
          }
          if (isOutcomeUnknown(error) && !isBusy(error)) {
            const after = await readSession();
            if (after === 'over') {
              this.#lostAnswers.set(user, CLOSURE, true);
              owner = null;
              return { kind: 'maybe' };
            }
            if (after !== null && after !== user) {
              await refused(user, unconfirmed);
              return { kind: 'gone' };
            }
            this.#lostAnswers.set(user, CLOSURE, true);
            return { kind: 'unsure', signedIn: after === user };
          }
          if ((await still(user)) === false) {
            movedOn(NOTHING_CHANGED);
            return { kind: 'gone' };
          }
          const failed = error instanceof ApiError ? error : null;
          // The password was compared, so the account is there.
          if (failed?.status === 422 && failed.problem?.type.endsWith('/wrong-password')) {
            return { kind: 'wrong-password' };
          }
          if (doubted) return { kind: 'unsure', signedIn: true };
          if (failed && isLimit(failed)) {
            return { kind: 'too-many', retryAfter: failed.retryAfter, retryAt: failed.problem?.retryAt ?? undefined };
          }
          return { kind: isBusy(error) ? 'busy' : 'failed' };
        }
      });
    };

    /** Whose session it is, read without the global handling of a 401; `over` when there is none, null if unread. */
    const readSession = async (): Promise<string | 'over' | null> => {
      try {
        const { data } = await unwrap(getCurrentUser());
        return data.id ?? null;
      } catch (error) {
        return isOver(error) ? 'over' : null;
      }
    };

    return {
      view: view.asReadonly(),
      switched: switched.asReadonly(),
      generation: generation.asReadonly(),
      save,
      download,
      close,
      /** A new press: what was said about another account has been read. */
      settle: (): void => switched.set(null),
      /** A read of the page again, for the person signed in. */
      retry: async (): Promise<void> => {
        if (owner) return load();
        const answered = await session.refresh();
        if (answered) follow(userId());
      },
      /**
       * Reads what is still ahead again, after asking who is signed in. Null when the page is another person's by now.
       */
      recount: async (): Promise<{ ahead: Ahead | null } | null> => {
        const user = owner;
        if (!user) return null;
        const ahead = await readAhead();
        const now = await still(user);
        if (!now) return now === null ? { ahead: null } : null;
        view.update((value) => ({ ...value, ahead }));
        return { ahead };
      },
    };
  }
}

/** The sign-in lock and the per-address limit, which closing shares: both answer 422 here. */
function isLimit(error: ApiError): boolean {
  const type = error.problem?.type ?? '';
  return type.endsWith('/sign-in-locked') || type.endsWith('/rate-limited');
}

/** What is said about the account that was on screen, when it is found to be another one's after a save. */
const NOTHING_UNSURE = {
  saved: 'The other account’s details were saved.',
  save: 'We couldn’t confirm whether the other account’s details were saved.',
} as const;

function isProfile(value: unknown): value is MyProfile {
  const profile = value as Partial<MyProfile> | null;
  return typeof profile?.id === 'string' && typeof profile.name === 'string' && typeof profile.email === 'string';
}

function shows(profile: MyProfile, request: UpdateMyProfileRequest): boolean {
  return profile.name === request.name && (profile.phone ?? null) === (request.phone ?? null);
}
