import { DOCUMENT, DestroyRef, Service, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  changePassword,
  closeMyAccount,
  downloadMyData,
  getCurrentUser,
  getMyProfile,
  listMyBookingItems,
  requestEmailChange,
  updateMyProfile,
} from '../../api/sdk.gen';
import type { CurrentUser, FieldError, MyDataExport, MyProfile, UpdateMyProfileRequest } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import type { ClosureOutcome } from '../../core/auth/closure-result';
import { ApiError, unwrap } from '../../core/http/api-error';
import { CsrfToken } from '../../core/http/csrf-token';
import { CLOSURE_CHANGE, EMAIL_CHANGE, LostAnswers, PASSWORD_CHANGE } from '../../core/http/lost-answers';
import { isBusy, isOutcomeUnknown } from '../../core/http/outcome';
import { saveFile } from '../../shared/util/save-file';
import { type EmailCancelled, OTHER_PASSWORD_UNSURE, type PasswordResult, changeOwnPassword } from './password-change';
import { type Wait, isLimit, waitOf } from './wait';

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface AccountSession {
  readonly user: Signal<CurrentUser | null>;
  readonly isCustomer: Signal<boolean>;
  refresh(): Promise<boolean>;
  /** The server has said that the session is over. */
  clear(): void;
  /** Told at once when an open session ends; call the result to stop. */
  whenSessionEnds(handler: (userId: string) => void): () => void;
  /** The account is closed, or may be: the person is forgotten here and the page that says so is opened. */
  closed(outcome: ClosureOutcome): Promise<void>;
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
 * be the same person after all. `about` is what is known of what was being done for the account that was on screen.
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
  /**
   * The saved record is not the one this page had. `previous` is what to merge against: the page's record, or what the
   * person's own earlier try had sent, where that is what is saved now (`own`). `unconfirmed`: a try got no answer, so
   * whether it was saved before the record changed again is not known.
   */
  | {
      readonly kind: 'changed';
      readonly cause: 'elsewhere' | 'own' | 'unconfirmed';
      readonly previous: MyProfile;
      readonly current: MyProfile;
    }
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
  | ({ readonly kind: 'too-many' } & Wait)
  | { readonly kind: 'busy' }
  | { readonly kind: 'failed' }
  /** No usable answer, and the session is still there, or nothing could be read: closed or not, nobody knows. */
  | { readonly kind: 'unsure'; readonly signedIn: boolean; readonly wait?: Wait }
  /** No usable answer, and the session is gone, which closing does. */
  | { readonly kind: 'maybe' }
  | { readonly kind: 'gone' };

export type EmailResult =
  /** `checked`: no answer came back at first, and the record showed the address waiting. */
  | { readonly kind: 'sent'; readonly to: string; readonly current: string; readonly checked?: boolean }
  /** `own`: it is the address this account signs in with by now. */
  | { readonly kind: 'in-use'; readonly own: boolean }
  | { readonly kind: 'fields'; readonly errors: readonly FieldError[] }
  | ({ readonly kind: 'too-many' } & Wait)
  | { readonly kind: 'busy' }
  | { readonly kind: 'failed' }
  /** No usable answer, or an earlier try had none: a link may have been sent. */
  | { readonly kind: 'unsure'; readonly to: string; readonly wait?: Wait }
  | { readonly kind: 'gone' };

export const NOTHING_CHANGED = 'Nothing was changed.';
const PROFILE = 'account profile';
const FILE_NAME = /filename="?(studio-booking-my-data-\d{4}-\d{2}-\d{2}\.json)"?/;
const LOADING: AccountView = { status: 'loading', loaded: null, ahead: null };

/** Whose change a sentence speaks of. */
interface Subject {
  readonly account: string;
  readonly details: string;
  readonly password: string;
  readonly link: string;
}

const YOURS: Subject = {
  account: 'your account',
  details: 'your details',
  password: 'your password',
  link: 'to your new address',
};
const THE_OTHER: Subject = {
  account: 'the other account',
  details: 'the other account’s details',
  password: 'the other account’s password',
  link: 'for the other account',
};
/** Where nobody can say who is signed in by now. */
const THAT_WAS_HERE: Subject = {
  account: 'the account that was on this page',
  details: 'the details of the account that was on this page',
  password: 'the password of the account that was on this page',
  link: 'for the account that was on this page',
};

const SAVED = 'The other account’s details were saved.';
const CLOSED = 'The other account was closed.';
const NOTHING_DOWNLOADED = 'Nothing was downloaded.';
const LINK_ASKED = 'A confirmation link was asked for the other account.';

/** Saves that got no answer: each was sent against the version `etag`, so none can land once that has moved on. */
interface LostSave {
  readonly etag: string;
  readonly sent: readonly UpdateMyProfileRequest[];
}

/** What the sections of the page are handed. */
export type MyAccount = ReturnType<MyAccountStore['open']>;

/**
 * The signed-in customer's own account (SCR-09: US-25, US-34 to US-37). Provided by the page. Everything it holds, and
 * everything it sends, belongs to the account it was loaded for (ADR-009).
 */
@Service({ autoProvided: false })
export class MyAccountStore {
  readonly #lostAnswers = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);
  readonly #csrf = inject(CsrfToken);
  readonly #document = inject(DOCUMENT);
  readonly #router = inject(Router);
  readonly #destroyRef = inject(DestroyRef);

  /** Call from an injection context. */
  open(session: AccountSession) {
    const userId = computed(() => (session.isCustomer() ? (session.user()?.id ?? null) : null));
    const view = signal<AccountView>(LOADING);
    const switched = signal<Switched | null>(null);
    /** Set once the account is closed, or may be: nothing of it is shown any more. */
    const ended = signal<ClosureOutcome | null>(null);
    /** Counts the accounts and loads the page has had: the forms are made anew for each. */
    const generation = signal(0);
    /** Counts the password changes made or perhaps made: an email link asked for before may be dead by now. */
    const linksInDoubt = signal(0);
    // What is known: whose page this is, who was here before and has not been spoken of yet (the server didn't say
    // who is signed in), and what was sent for an account and is not settled.
    let owner: string | null = null;
    let before: string | null = null;
    const underWay = new Set<string>();
    const lostSaves = new Map<string, LostSave>();
    let reads = 0;
    // The record's re-reads, numbered as they start: the last one taken, and the last one that was out when a change of
    // address was accepted. An answer at or below either is older than the page and changes nothing.
    let rereads = 0;
    let taken = 0;
    let outdated = 0;
    /** Counts the addresses asked for, to know whether one was since the password changed. */
    let asked = 0;

    /** Sent and not answered yet, or answered by nothing that says what became of it. */
    const inDoubt = (user: string, change: string): boolean =>
      underWay.has(`${change} ${user}`) || this.#lostAnswers.has(user, change);

    /** What is not known about an account's changes, or null where everything sent for it is settled. */
    const unconfirmed = (user: string, whose: Subject): string | null =>
      [
        inDoubt(user, CLOSURE_CHANGE) ? `We couldn’t confirm whether ${whose.account} was closed.` : null,
        inDoubt(user, PROFILE) ? `We couldn’t confirm whether ${whose.details} were saved.` : null,
        inDoubt(user, PASSWORD_CHANGE) ? `We couldn’t confirm whether ${whose.password} was changed.` : null,
        inDoubt(user, EMAIL_CHANGE) ? `We couldn’t confirm whether a confirmation link was sent ${whose.link}.` : null,
      ]
        .filter(Boolean)
        .join(' ') || null;

    /** What the box says about the account that was here before: "nothing" only where nothing is in doubt. */
    const about = (user: string, download = false, settled?: string): string => {
      const known = settled ?? unconfirmed(user, THE_OTHER);
      if (download) return known ? `${NOTHING_DOWNLOADED} ${known}` : NOTHING_DOWNLOADED;
      return known ?? NOTHING_CHANGED;
    };

    /** The same, where it turned out to be the same person. */
    const aboutSame = (user: string, download = false): string => {
      const doubt = unconfirmed(user, YOURS);
      const nothing = download ? NOTHING_DOWNLOADED : NOTHING_CHANGED;
      if (!doubt) return `${nothing} Try again.`;
      return download ? `${NOTHING_DOWNLOADED} ${doubt}` : doubt;
    };

    /** Under "We couldn't load your account". */
    const loadMessage = computed((): string => {
      if (view().status !== 'failed') return '';
      // The box above has already said what is known.
      if (switched()) return 'Try again.';
      const user = owner ?? before;
      const doubt = user ? unconfirmed(user, owner ? YOURS : THAT_WAS_HERE) : null;
      return `${doubt ?? NOTHING_CHANGED} Try again.`;
    });

    /** A read of the saved record settles lost saves: what they sent is there, or their version has moved on. */
    const settleSave = (user: string, loaded: Loaded): void => {
      const lost = lostSaves.get(user);
      if (!lost) return;
      if (loaded.etag === lost.etag && !lost.sent.every((sent) => shows(loaded.profile, sent))) return;
      lostSaves.delete(user);
      this.#lostAnswers.set(user, PROFILE, false);
    };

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
        else {
          settleSave(user, loaded);
          view.set({ status: 'ready', loaded, ahead });
        }
      } catch (error) {
        if (read !== reads) return;
        // Refused: another window may have signed in as staff, whom the page leaves for the refused page (SCR-09).
        if (error instanceof ApiError && error.status === 403) {
          await session.refresh();
          follow(userId());
          if (read !== reads) return;
        }
        const reference = error instanceof ApiError ? error.correlationId : undefined;
        view.set({ ...LOADING, status: 'failed', reference });
      }
    };

    /** Drops what is on screen, and whatever is still being read for it. */
    const blank = (status: AccountView['status']): void => {
      reads++;
      generation.update((value) => value + 1);
      view.set({ ...LOADING, status });
    };

    /** Signed out, or not a customer any more: the page leaves, and nothing more is read. */
    const follow = (user: string | null): void => {
      if (ended() || (user === owner && !(user && before))) return;
      const previous = owner ?? before;
      owner = user;
      blank('loading');
      if (user) {
        before = null;
        if (previous) {
          const same = previous === user;
          switched.set({ same, about: same ? aboutSame(user) : about(previous) });
        }
      }
      void load();
    };

    effect(() => {
      const user = userId();
      untracked(() => follow(user));
    });

    // The address changes by a link, often in another tab: once the session names another one than the record on the
    // page, the record is read again (not the other way round, so a failed read is not repeated).
    const address = computed(() => session.user()?.email.toLowerCase());
    effect(() => {
      const signedIn = address();
      untracked(() => {
        const shown = view().loaded?.profile;
        if (!signedIn || !shown || shown.id !== userId() || shown.email.toLowerCase() === signedIn) return;
        void reread(shown.id);
      });
    });

    // With a closure in doubt, the session's end may be its doing, whichever request finds it: a sign-in could not
    // work then, so the page says what is known instead.
    const release = session.whenSessionEnds((user) => {
      if ((owner ?? before) !== user || !this.#lostAnswers.has(user, CLOSURE_CHANGE)) return;
      end('unsure');
      void session.closed('unsure');
    });
    this.#destroyRef.onDestroy(release);

    /** Whether the page is still `user`'s, after asking the server. Null when it didn't say. */
    const still = async (user: string): Promise<boolean | null> => {
      if (owner !== user) return false;
      const answered = await session.refresh();
      follow(userId());
      if (owner !== user) return false;
      return answered ? true : null;
    };

    /**
     * The page is not this session's: the server refused a change as not the signed-in account's (409
     * `different-account`), or another account turned up with an answer. The page and everything typed go, and the
     * server is asked who is signed in.
     */
    const refused = async (user: string, download = false, settled?: string): Promise<void> => {
      const answered = await session.refresh();
      if (!answered) {
        // Nobody can be named, so no form is offered: whoever's it would be is not known.
        before = user;
        owner = null;
        switched.set(null);
        blank('failed');
        return;
      }
      follow(userId());
      if (!owner) return;
      if (owner !== user) switched.set({ same: false, about: about(user, download, settled) });
      else {
        switched.set({ same: true, about: aboutSame(user, download) });
        generation.update((value) => value + 1);
        await load();
      }
    };

    /** The page turned out to be another account's without a change being refused. */
    const movedOn = (user: string, download = false, settled?: string): void => {
      const now = switched();
      if (now && !now.same && owner) switched.set({ same: false, about: about(user, download, settled) });
    };

    const isOver = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

    const save = async (request: UpdateMyProfileRequest, base: Loaded): Promise<SaveResult> => {
      const user = base.profile.id;
      if (owner !== user) return { kind: 'gone' };
      const changes = !shows(base.profile, request);
      const earlier = lostSaves.get(user);
      const doubtedBefore = this.#lostAnswers.has(user, PROFILE);
      const keep = (loaded: Loaded) => view.update((value) => ({ ...value, loaded }));
      const key = `${PROFILE} ${user}`;
      underWay.add(key);
      try {
        const answer = await unwrap(
          updateMyProfile({ headers: { 'X-Account-Id': user, 'If-Match': base.etag }, body: request }),
        );
        if (!isProfile(answer.data) || !answer.etag) throw new ApiError(200, null);
        underWay.delete(key);
        const saved = { profile: answer.data, etag: answer.etag };
        if (lostSaves.has(user)) settleSave(user, saved);
        else this.#lostAnswers.set(user, PROFILE, false);
        if ((await still(user)) === false) {
          movedOn(user, false, SAVED);
          return { kind: 'gone' };
        }
        keep(saved);
        return { kind: 'saved' };
      } catch (error) {
        underWay.delete(key);
        if (isOver(error)) return { kind: 'gone' };
        const unknown = isOutcomeUnknown(error) && !isBusy(error);
        if (error instanceof ApiError && error.isDifferentAccount) {
          await refused(user);
          return { kind: 'gone' };
        }
        if (unknown || (error instanceof ApiError && error.status === 412)) {
          if (unknown) {
            const sent = earlier?.etag === base.etag ? [...earlier.sent, request] : [request];
            lostSaves.set(user, { etag: base.etag, sent });
            this.#lostAnswers.set(user, PROFILE, true);
          }
          let current: Loaded | null = null;
          try {
            current = await readProfile();
          } catch (failure) {
            if (isOver(failure)) return { kind: 'gone' };
          }
          // Somebody else's record says nothing about this one.
          if (current && current.profile.id !== user) current = null;
          if (current) settleSave(user, current);
          const result = judge({ request, base, current, changes, unknown, earlier, doubtedBefore });
          if (current && (result.kind === 'saved' || result.kind === 'already')) {
            this.#lostAnswers.set(user, PROFILE, lostSaves.has(user));
          }
          if ((await still(user)) === false) {
            movedOn(user, false, result.kind === 'saved' ? SAVED : undefined);
            return { kind: 'gone' };
          }
          if (current) keep(current);
          return result;
        }
        if ((await still(user)) === false) {
          movedOn(user);
          return { kind: 'gone' };
        }
        // What the server says about a field holds whatever became of an earlier try.
        if (error instanceof ApiError && error.status === 400 && error.fieldErrors.length > 0) {
          return { kind: 'fields', errors: error.fieldErrors };
        }
        // An earlier try may still land: a refusal of this one does not say that nothing was saved.
        if (this.#lostAnswers.has(user, PROFILE)) return { kind: 'unsure' };
        return { kind: isBusy(error) ? 'busy' : 'failed' };
      }
    };

    /**
     * The record again after a change of address or password, which can move its version. Where name and phone are as
     * the form was filled, the new version is taken; otherwise the form keeps its version, so that a save is compared.
     */
    const reread = async (user: string): Promise<Loaded | null> => {
      const turn = ++rereads;
      let now: Loaded;
      try {
        now = await readProfile();
      } catch {
        return null;
      }
      if (now.profile.id !== user || owner !== user) return null;
      if (turn <= Math.max(taken, outdated)) return now;
      taken = turn;
      view.update((value) => {
        const was = value.loaded;
        if (!was) return value;
        const same = was.profile.name === now.profile.name && was.profile.phone === now.profile.phone;
        const { email, pendingEmail } = now.profile;
        return { ...value, loaded: same ? now : { etag: was.etag, profile: { ...was.profile, email, pendingEmail } } };
      });
      return now;
    };

    const requestEmail = async (newEmail: string): Promise<EmailResult> => {
      const user = owner;
      const shown = view().loaded?.profile;
      if (!user || !shown) return { kind: 'gone' };
      const to = newEmail.toLowerCase();
      asked++;
      const doubted = this.#lostAnswers.has(user, EMAIL_CHANGE);
      // What waits now, to tell afterwards whether this press is what made the address wait.
      const before = await reread(user);
      const key = `${EMAIL_CHANGE} ${user}`;
      underWay.add(key);
      try {
        const sent = await requestEmailChange({ headers: { 'X-Account-Id': user }, body: { newEmail } });
        await unwrap(Promise.resolve(sent));
        if (sent.error !== undefined || sent.response.status !== 202) throw new ApiError(200, null);
        underWay.delete(key);
        // What is out was asked before this: it may not show the address as waiting.
        outdated = rereads;
        this.#lostAnswers.set(user, EMAIL_CHANGE, false);
        if ((await still(user)) === false) {
          movedOn(user, false, LINK_ASKED);
          return { kind: 'gone' };
        }
        const now = await reread(user);
        return { kind: 'sent', to: newEmail, current: now?.profile.email ?? shown.email };
      } catch (error) {
        underWay.delete(key);
        if (isOver(error)) return { kind: 'gone' };
        const failed = error instanceof ApiError ? error : null;
        if (failed?.isDifferentAccount) {
          await refused(user);
          return { kind: 'gone' };
        }
        const unknown = isOutcomeUnknown(error) && !isBusy(error);
        if (unknown) this.#lostAnswers.set(user, EMAIL_CHANGE, true);
        const now = unknown ? await reread(user) : null;
        if ((await still(user)) === false) {
          movedOn(user);
          return { kind: 'gone' };
        }
        if (unknown) {
          // Waiting now and not before: this request's work. Anything else says nothing, as it may still land.
          const waits = now?.profile.pendingEmail?.toLowerCase() === to;
          if (!waits || !before || before.profile.pendingEmail?.toLowerCase() === to) {
            return { kind: 'unsure', to: newEmail };
          }
          this.#lostAnswers.set(user, EMAIL_CHANGE, false);
          return { kind: 'sent', to: newEmail, current: now.profile.email, checked: true };
        }
        // What this answer says of the address holds, whatever became of an earlier try.
        if (failed?.status === 409 && failed.problem?.type.endsWith('/email-in-use')) {
          // Also said of one's own address, confirmed meanwhile: the record tells which it is.
          const own = (await reread(user))?.profile.email.toLowerCase() === to;
          return { kind: 'in-use', own };
        }
        if (failed?.status === 400 && failed.fieldErrors.length > 0) {
          return { kind: 'fields', errors: failed.fieldErrors };
        }
        const wait = failed && isLimit(failed) ? waitOf(failed) : undefined;
        if (doubted) return { kind: 'unsure', to: newEmail, wait };
        if (wait) return { kind: 'too-many', ...wait };
        return { kind: isBusy(error) ? 'busy' : 'failed' };
      }
    };

    const setPassword = async (currentPassword: string, newPassword: string): Promise<PasswordResult> => {
      const user = owner;
      if (!user) return { kind: 'gone' };
      const waiting = await reread(user);
      const key = `${PASSWORD_CHANGE} ${user}`;
      // In doubt only while the request itself is on its way: what comes before and after it is known.
      const send = async (headers: Record<string, string>) => {
        underWay.add(key);
        try {
          return await changePassword({ body: { currentPassword, newPassword }, headers });
        } finally {
          underWay.delete(key);
        }
      };
      const result = await changeOwnPassword(
        user,
        {
          lost: this.#lostAnswers,
          actions: this.#actions,
          csrf: this.#csrf,
          still: async () => {
            const answer = await still(user);
            if (answer === false) movedOn(user);
            return answer;
          },
          session: readSession,
          ended: async () => {
            session.clear();
            await this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/account' } });
          },
          refused: () => refused(user),
          changedElsewhere: () => movedOn(user, false, OTHER_PASSWORD_UNSURE),
        },
        send,
      );
      if (result.kind !== 'changed' && result.kind !== 'unsure') return result;
      // Before the record is read: what is asked for while that read is out is newer than this change.
      linksInDoubt.update((value) => value + 1);
      if (result.kind === 'unsure') {
        // Not waited for: the doubt is said at once.
        void rereadAfterPassword(user);
        return result;
      }
      const askedBefore = asked;
      const now = await rereadAfterPassword(user);
      // Asked for again meanwhile: nobody is told to ask again.
      return { kind: 'changed', emailCancelled: asked === askedBefore ? cancelled(waiting, now) : 'no' };
    };

    /**
     * The record after the password changed, or may have. Where it can't be read, and no later read has been taken,
     * nothing is claimed of the address that was waiting.
     */
    const rereadAfterPassword = async (user: string): Promise<Loaded | null> => {
      const turn = rereads + 1;
      const now = await reread(user);
      if (!now && taken < turn) forgetWaiting(user);
      return now;
    };

    /** The page stops saying that a link waits: neither that it does nor that it doesn't is known from what it has. */
    const forgetWaiting = (user: string): void => {
      view.update((value) => {
        const loaded = value.loaded;
        if (!loaded || loaded.profile.id !== user) return value;
        return { ...value, loaded: { ...loaded, profile: { ...loaded.profile, pendingEmail: null } } };
      });
    };

    const download = async (): Promise<DownloadResult> => {
      const user = owner;
      if (!user) return { kind: 'gone' };
      try {
        const { data, response } = await downloadMyDataAnswer();
        const now = await still(user);
        if (now === null) return { kind: 'failed', offline: false };
        if (!now) {
          movedOn(user, true);
          return { kind: 'gone' };
        }
        // The file is this account's, whoever was signed in while it was made.
        if (data.account.id !== user) {
          await refused(user, true);
          return { kind: 'gone' };
        }
        const name = FILE_NAME.exec(response)?.[1] ?? 'studio-booking-my-data.json';
        const bytes = saveFile(this.#document, name, JSON.stringify(data, null, 2));
        return { kind: 'done', name, bytes };
      } catch (error) {
        if (isOver(error)) return { kind: 'gone' };
        if ((await still(user)) === false) {
          movedOn(user, true);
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
      const result = await this.#actions.during(() => sendClosure(password, user));
      // Outside the action, so that the session's end is not reported as having cut one off. Also where the person has
      // gone elsewhere meanwhile: the account is closed, or may be.
      if (result.kind === 'closed') void session.closed('closed');
      if (result.kind === 'maybe') void session.closed('unsure');
      return result;
    };

    /** The account is closed, or may be: nothing of it stays on screen, from this moment. */
    const end = (outcome: ClosureOutcome): void => {
      owner = null;
      before = null;
      switched.set(null);
      ended.set(outcome);
      blank('loading');
    };

    const sendClosure = async (password: string, user: string): Promise<CloseResult> => {
      const doubted = this.#lostAnswers.has(user, CLOSURE_CHANGE);
      const key = `${CLOSURE_CHANGE} ${user}`;
      underWay.add(key);
      try {
        const sent = await closeMyAccount({ headers: { 'X-Account-Id': user }, body: { password } });
        await unwrap(Promise.resolve(sent));
        // Only 204 says that it is closed: any other success is an answer nobody can read.
        if (sent.error !== undefined || sent.response.status !== 204) throw new ApiError(200, null);
        underWay.delete(key);
        this.#lostAnswers.set(user, CLOSURE_CHANGE, false);
        // Not where the page is already another person's: theirs stays.
        if (owner === user) {
          reads++;
          view.set(LOADING);
        }
        // Someone else may have signed in while this was under way: they are not the one whose account is closed.
        const now = await readSession();
        const another = [now, session.user()?.id].some((id) => id && id !== 'over' && id !== user);
        if (another) {
          await refused(user, false, CLOSED);
          return { kind: 'gone' };
        }
        end('closed');
        return { kind: 'closed' };
      } catch (error) {
        underWay.delete(key);
        if (isOver(error)) {
          if (doubted) {
            end('unsure');
            return { kind: 'maybe' };
          }
          session.clear();
          await this.#router.navigate(['/signed-out'], { queryParams: { return: '/my/account' } });
          return { kind: 'gone' };
        }
        if (error instanceof ApiError && error.isDifferentAccount) {
          await refused(user);
          return { kind: 'gone' };
        }
        if (isOutcomeUnknown(error) && !isBusy(error)) {
          this.#lostAnswers.set(user, CLOSURE_CHANGE, true);
          const after = await readSession();
          if (after === 'over') {
            end('unsure');
            return { kind: 'maybe' };
          }
          if (after !== null && after !== user) {
            await refused(user);
            return { kind: 'gone' };
          }
          return { kind: 'unsure', signedIn: after === user };
        }
        if ((await still(user)) === false) {
          movedOn(user);
          return { kind: 'gone' };
        }
        const failed = error instanceof ApiError ? error : null;
        // The password was compared, so the account is there.
        if (failed?.status === 422 && failed.problem?.type.endsWith('/wrong-password')) {
          return { kind: 'wrong-password' };
        }
        const wait = failed && isLimit(failed) ? waitOf(failed) : undefined;
        // An earlier try may have closed it: the doubt stays, and so does what is known about waiting.
        if (doubted) return { kind: 'unsure', signedIn: true, wait };
        if (wait) return { kind: 'too-many', ...wait };
        return { kind: isBusy(error) ? 'busy' : 'failed' };
      }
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
      ended: ended.asReadonly(),
      loadMessage,
      generation: generation.asReadonly(),
      linksInDoubt: linksInDoubt.asReadonly(),
      save,
      download,
      close,
      requestEmail,
      setPassword,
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

/** A change of address that was waiting goes with the old password (FR-25). Said only as far as it was read. */
function cancelled(before: Loaded | null, after: Loaded | null): EmailCancelled {
  if (before && !before.profile.pendingEmail) return 'no';
  if (!before || !after) return 'maybe';
  // Confirmed meanwhile is not cancelled.
  return !after.profile.pendingEmail && after.profile.email === before.profile.email ? 'yes' : 'no';
}

/** What a save that was not simply answered came to, from the record read afterwards (`current`). */
function judge(save: {
  request: UpdateMyProfileRequest;
  base: Loaded;
  current: Loaded | null;
  changes: boolean;
  unknown: boolean;
  earlier: LostSave | undefined;
  doubtedBefore: boolean;
}): SaveResult {
  const { request, base, current, changes, unknown, earlier, doubtedBefore } = save;
  const doubted = unknown || doubtedBefore;
  // Refused, and no earlier try is open: nothing was saved, whether or not the record can be read.
  if (!current) return { kind: doubted ? 'unsure' : 'failed' };
  const moved = current.etag !== base.etag;
  if (shows(current.profile, request)) {
    // A new version that holds what was sent, and differs from before, is this request's work.
    return unknown && changes && moved ? { kind: 'saved', checked: true } : { kind: 'already' };
  }
  if (!moved) return { kind: doubted ? 'unsure' : 'failed' };
  const own = earlier?.sent.find((sent) => shows(current.profile, sent));
  if (own) {
    const previous = { ...base.profile, name: own.name, phone: own.phone };
    return { kind: 'changed', cause: 'own', previous, current: current.profile };
  }
  const cause = doubted ? 'unconfirmed' : 'elsewhere';
  return { kind: 'changed', cause, previous: base.profile, current: current.profile };
}

function isProfile(value: unknown): value is MyProfile {
  const profile = value as Partial<MyProfile> | null;
  return typeof profile?.id === 'string' && typeof profile.name === 'string' && typeof profile.email === 'string';
}

function shows(profile: MyProfile, request: UpdateMyProfileRequest): boolean {
  // The server composes names (NFC), so what was typed decomposed comes back composed.
  return (
    profile.name.normalize('NFC') === request.name.normalize('NFC') &&
    (profile.phone ?? null) === (request.phone ?? null)
  );
}
