import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { emailAddress } from './email-rules';

const refused = (address: string, use: 'store' | 'lookup') =>
  TestBed.runInInjectionContext(() => {
    const field = form(signal({ email: address }), (path) => emailAddress(path.email, use, 'Enter it'));
    return field.email().errors().length > 0;
  });

describe('emailAddress', () => {
  // R8: whoever can sign up can sign in.
  it.each([
    'ana@example.com',
    '"ana"@example.com',
    'a(b)c@example.com',
    "o'brien+1@mail.example.co.uk",
    'a,b@xn--bcher-kva.example',
  ])('an address that can be stored can be looked up: %s', (address) => {
    expect(refused(address, 'store')).toBe(false);
    expect(refused(address, 'lookup')).toBe(false);
  });

  it('looks up an old address without a dot in its domain, and stores none', () => {
    expect(refused('olu@studio', 'lookup')).toBe(false);
    expect(refused('olu@studio', 'store')).toBe(true);
  });

  it.each(['ana', 'ana@', 'ana@bücher.example', 'ana @example.com'])('refuses %s either way', (address) => {
    expect(refused(address, 'store')).toBe(true);
    expect(refused(address, 'lookup')).toBe(true);
  });
});
