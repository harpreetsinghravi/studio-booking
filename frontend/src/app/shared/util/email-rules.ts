import type { SchemaPath } from '@angular/forms/signals';
import { validate } from '@angular/forms/signals';
import { NEW_EMAIL } from './new-email';

export const EMAIL_FORMAT = 'Enter an email address like name@example.com';
export const EMAIL_TOO_LONG = 'Use 254 characters or fewer';

/** An address to look up (sign-in, password reset): ASCII, as every stored address is. */
const LOOKUP_EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;

/**
 * The rules of every email field, judged on the address without the spaces around it (which is what gets sent).
 * `store` is for an address the app will keep (contract `NewEmail`), `lookup` for one it only searches for.
 */
export function emailAddress(path: SchemaPath<string>, use: 'store' | 'lookup', required: string): void {
  validate(path, ({ value }) => {
    const address = value().trim();
    if (!address) return { kind: 'required', message: required };
    if (address.length > 254) return { kind: 'max-length', message: EMAIL_TOO_LONG };
    const pattern = use === 'store' ? NEW_EMAIL : LOOKUP_EMAIL;
    return pattern.test(address) ? null : { kind: 'email', message: EMAIL_FORMAT };
  });
}
