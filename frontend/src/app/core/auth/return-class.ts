import { Service, inject } from '@angular/core';

export interface RememberedClass {
  /** A class page of this site: `/classes/:id`. */
  readonly path: string;
  readonly title: string;
}

const KEY = 'return-class';
const KEPT_MS = 24 * 60 * 60 * 1000;
const CLASS_PATH = /^\/classes\/[A-Za-z0-9-]+$/;

export function isClassPath(path: string | undefined): path is string {
  return !!path && CLASS_PATH.test(path);
}

/**
 * The class someone was looking at when they created an account, for the page their emailed link opens (SCR-07): that
 * is usually another tab, so it is kept in this browser, for as long as the link works, and removed on sign-out or the
 * next time the site is opened after that ({@link forgetExpiredClass}). The privacy notice says so.
 * Storage that is refused (private windows, full quota) only means that signing in does not return to the class.
 */
@Service()
export class ReturnClass {
  remember(item: RememberedClass): void {
    if (!isClassPath(item.path)) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...item, until: Date.now() + KEPT_MS }));
    } catch {
      // Nothing to do: see above.
    }
  }

  forget(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Storage is refused, so nothing is kept either.
    }
  }

  read(): RememberedClass | null {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (!kept || typeof kept !== 'object' || !('path' in kept && 'title' in kept && 'until' in kept)) return null;
      const { path, title, until } = kept;
      if (typeof path !== 'string' || typeof title !== 'string' || !isClassPath(path)) return null;
      if (typeof until !== 'number' || until < Date.now()) {
        this.forget();
        return null;
      }
      return { path, title };
    } catch {
      return null;
    }
  }
}

/** Run as an app initializer: reading an expired entry removes it. */
export function forgetExpiredClass(): void {
  inject(ReturnClass).read();
}
