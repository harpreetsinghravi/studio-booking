import { Service, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { changePassword, getCurrentUser } from '../../api/sdk.gen';
import type { CurrentUser } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { ApiError, unwrap } from '../../core/http/api-error';
import { CsrfToken } from '../../core/http/csrf-token';
import { LostAnswers, PASSWORD_CHANGE } from '../../core/http/lost-answers';
import { OTHER_PASSWORD_UNSURE, type PasswordResult, changeOwnPassword } from './password-change';

/** Who is signed in. The page hands this over (the auth store): stores don't import each other. */
export interface StaffSession {
  readonly user: Signal<CurrentUser | null>;
  readonly isStaff: Signal<boolean>;
  /** Nobody can say who is signed in, since the session named somebody else (AuthStore.identityUnread). */
  readonly unread: Signal<boolean>;
  markUnread(): void;
  refresh(): Promise<boolean>;
  clear(): void;
}

/**
 * The page turned out not to be surely the session's: `other` member of staff is signed in; the `same` person was found
 * again; or the session named somebody else and then nobody could say who (`unread`). `about` is what is known of what
 * was being done.
 */
export interface StaffSwitched {
  readonly who: 'other' | 'same' | 'unread';
  readonly about: string;
}

export type StaffProfile = ReturnType<StaffProfileStore['open']>;

const OWN_PASSWORD_UNSURE = 'We couldn’t confirm whether your password was changed.';

/** The staff member's own profile (SCR-16, US-35). Provided by the page; everything belongs to one person. */
@Service({ autoProvided: false })
export class StaffProfileStore {
  readonly #lost = inject(LostAnswers);
  readonly #actions = inject(ActionsUnderWay);
  readonly #csrf = inject(CsrfToken);
  readonly #router = inject(Router);

  /** Call from an injection context. */
  open(session: StaffSession) {
    const userId = computed(() => (session.isStaff() ? (session.user()?.id ?? null) : null));
    const switched = signal<StaffSwitched | null>(null);
    /** Counts the people the page has had: the form is made anew for each. */
    const generation = signal(0);
    let owner = userId();
    let underWay: string | null = null;

    /** "Nothing was changed" only where nothing of that person's is on its way or in doubt. */
    const about = (user: string): string =>
      underWay === user || this.#lost.has(user, PASSWORD_CHANGE)
        ? 'We couldn’t confirm whether the other account’s password was changed.'
        : 'Nothing was changed.';

    const follow = (user: string | null): void => {
      // Signed out, or a customer: the page leaves (its own effect), and nothing is said here.
      if (!user || user === owner) return;
      if (owner) switched.set({ who: 'other', about: about(owner) });
      owner = user;
      generation.update((value) => value + 1);
    };
    effect(() => {
      const user = userId();
      untracked(() => follow(user));
    });

    // A later read found the page's own person after all: the box no longer says that nobody can be told.
    effect(() => {
      const unread = session.unread();
      untracked(() => {
        if (unread || switched()?.who !== 'unread' || userId() !== owner) return;
        switched.set({ who: 'same', about: OWN_PASSWORD_UNSURE });
      });
    });

    const still = async (user: string): Promise<boolean | null> => {
      if (owner !== user) return false;
      const answered = await session.refresh();
      follow(userId());
      if (userId() !== user) return false;
      return answered ? true : null;
    };

    const readSession = async (): Promise<string | 'over' | null> => {
      try {
        const { data } = await unwrap(getCurrentUser());
        return data.id ?? null;
      } catch (error) {
        return error instanceof ApiError && error.status === 401 ? 'over' : null;
      }
    };

    const setPassword = (currentPassword: string, newPassword: string): Promise<PasswordResult> => {
      const user = owner;
      if (!user) return Promise.resolve({ kind: 'gone' });
      return changeOwnPassword(
        user,
        {
          lost: this.#lost,
          actions: this.#actions,
          csrf: this.#csrf,
          still: () => still(user),
          session: readSession,
          ended: async () => {
            session.clear();
            await this.#router.navigate(['/signed-out'], { queryParams: { return: '/office/profile' } });
          },
          refused: async () => {
            const answered = await session.refresh();
            follow(userId());
            // Followed to another person, or to nobody (the page leaves): said there.
            if (owner !== user || (answered && userId() !== user)) return;
            // The page is still this person's by name, and its form is not left filled: the lost answer is said.
            generation.update((value) => value + 1);
            if (!answered) session.markUnread();
            switched.set(
              answered
                ? { who: 'same', about: OWN_PASSWORD_UNSURE }
                : {
                    who: 'unread',
                    about: 'We couldn’t confirm whether the password of the account that was on this page was changed.',
                  },
            );
          },
          changedElsewhere: () => switched.set({ who: 'other', about: OTHER_PASSWORD_UNSURE }),
        },
        async (headers) => {
          underWay = user;
          try {
            return await changePassword({ body: { currentPassword, newPassword }, headers });
          } finally {
            underWay = null;
          }
        },
      );
    };

    return {
      switched: switched.asReadonly(),
      generation: generation.asReadonly(),
      setPassword,
      /** A new press: what was said about another account has been read. */
      settle: (): void => switched.set(null),
    };
  }
}
