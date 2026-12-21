import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { email, form, required } from '@angular/forms/signals';
import { FieldErrors } from './field-errors';

describe('FieldErrors timing', () => {
  function setup() {
    return TestBed.runInInjectionContext(() => {
      const model = signal({ email: '' });
      const f = form(model, (p) => {
        required(p.email, { message: 'Enter your email address' });
        email(p.email, { message: 'Enter a valid-format email' });
      });
      const submitted = signal(false);
      return { model, f, submitted, errors: new FieldErrors(submitted) };
    });
  }

  it('hides "required" on blur of an empty field (NN/g: no premature errors)', () => {
    const { f, errors } = setup();
    f.email().markAsTouched();
    expect(errors.message(f.email)).toBeNull();
  });

  it('shows format errors after blur once there is a value', () => {
    const { f, model, errors } = setup();
    model.set({ email: 'abc' });
    f.email().markAsTouched();
    expect(errors.message(f.email)).toBe('Enter a valid-format email');
  });

  it('shows required errors after a submit attempt and clears them when fixed', () => {
    const { f, model, submitted, errors } = setup();
    submitted.set(true);
    expect(errors.message(f.email)).toBe('Enter your email address');
    model.set({ email: 'a@example.com' });
    expect(errors.message(f.email)).toBeNull();
  });
});
