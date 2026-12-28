import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, WritableSignal, inject } from '@angular/core';
import { FieldTree, submit } from '@angular/forms/signals';
import { clearIfStillSaid } from './clear-if-still-said';

type SubmitAction<T> = NonNullable<Extract<Parameters<typeof submit<T>>[1], (...args: never[]) => unknown>>;

/**
 * How every form is submitted. Signal Forms' `submit()` with two additions:
 * - A failure the server reported without naming a field (offline, 5xx, refusal) is dropped first. Such an error
 *   otherwise stays until a value changes, keeps the form invalid and makes "try again" send nothing. Field errors
 *   stay: that value is still the one the server refused. (The errors are reset by a new model object.)
 * - The busy state is announced (_shared.md G6, WCAG 4.1.3) and removed once the request has settled, without removing
 *   anything else that was announced meanwhile.
 */
export function injectFormSubmit() {
  const announcer = inject(LiveAnnouncer);
  const document = inject(DOCUMENT);
  return <T extends object>(
    model: WritableSignal<T>,
    form: FieldTree<T>,
    busy: string,
    action: SubmitAction<T>,
  ): Promise<boolean> => {
    model.update((value) => ({ ...value }));
    return submit(form, async (field, detail) => {
      const announced = announcer.announce(busy, 'polite');
      try {
        return await action(field, detail);
      } finally {
        clearIfStillSaid(announcer, announced, document, busy);
      }
    });
  };
}
