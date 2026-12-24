import { Signal } from '@angular/core';
import type { FieldTree, ValidationError } from '@angular/forms/signals';
import type { ErrorStateMatcher } from '@angular/material/core';

function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** One entry in the error summary (app-error-summary). */
export interface ErrorSummaryItem {
  /** id of the input to focus, or undefined for form-level errors. */
  readonly targetId?: string;
  readonly message: string;
  /** A link that belongs to the message, set right after it; `after` closes the sentence. */
  readonly link?: ErrorSummaryLink;
  /** A second one, for a sentence that offers two ways on (set after `link.after`). */
  readonly more?: ErrorSummaryLink;
}

/** `href` opens in a new tab, so that the form is left as it is; `route` is a page of this app, in the same tab. */
export type ErrorSummaryLink = { readonly text: string; readonly after?: string } & (
  | { readonly href: string; readonly route?: never }
  | { readonly route: string; readonly query?: Readonly<Record<string, string>>; readonly href?: never }
);

/**
 * Error display timing (ux-expertise forms-and-errors §2, NN/g + Baymard):
 * - format/range errors appear after blur once the field has a value,
 * - "required" errors appear only after a submit attempt,
 * - everything clears as soon as the input becomes valid.
 */
export class FieldErrors {
  constructor(private readonly submitAttempted: Signal<boolean>) {}

  /** The message to show for a field now, or null. */
  message(field: FieldTree<unknown>): string | null {
    const state = field();
    const errors: readonly ValidationError[] = state.errors();
    if (errors.length === 0) return null;
    if (this.submitAttempted()) return errors[0].message ?? null;
    if (state.touched() && hasValue(state.value())) {
      return errors.find((error) => error.kind !== 'required')?.message ?? null;
    }
    return null;
  }

  /** {@link message} as shown under the field: prefixed "Error: " (_shared.md G6). The summary has no prefix. */
  inline(field: FieldTree<unknown>): string | null {
    const message = this.message(field);
    return message === null ? null : `Error: ${message}`;
  }

  /** Keeps Angular Material's error colouring in step with {@link message}. */
  matcher(field: FieldTree<unknown>): ErrorStateMatcher {
    return { isErrorState: () => this.message(field) !== null };
  }

  /** Items for the error summary: one per field with an error, in form order. */
  summary(
    fields: readonly (readonly [string, FieldTree<unknown>])[],
    formErrors: readonly ValidationError[] = [],
  ): ErrorSummaryItem[] {
    const items: ErrorSummaryItem[] = formErrors.flatMap((e) => (e.message ? [{ message: e.message }] : []));
    for (const [targetId, field] of fields) {
      const message = field().errors()[0]?.message;
      if (message) items.push({ targetId, message });
    }
    return items;
  }
}
