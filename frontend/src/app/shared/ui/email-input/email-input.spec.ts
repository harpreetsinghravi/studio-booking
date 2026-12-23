import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormField, form } from '@angular/forms/signals';
import { EmailInput } from './email-input';
import { EMAIL_FORMAT, emailAddress } from '../../util/email-rules';

@Component({
  imports: [FormField, EmailInput],
  template: '<input appEmailInput [formField]="f.email" />',
})
class Host {
  readonly model = signal({ email: '' });
  readonly f = form(this.model, (path) => emailAddress(path.email, 'lookup', 'Enter your email address'));
}

describe('the shared email input', () => {
  async function typed(value: string) {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    const errors = fixture.componentInstance.f.email().errors();
    return { input, model: fixture.componentInstance.model().email, message: errors[0]?.message };
  }

  it('is a text field with the email keyboard, so that no browser rewrites what is typed', async () => {
    const { input } = await typed('');
    expect(input.type).toBe('text');
    expect(input.getAttribute('inputmode')).toBe('email');
    expect(input.getAttribute('autocapitalize')).toBe('none');
    expect(input.getAttribute('spellcheck')).toBe('false');
  });

  // OI-E2: the browser takes nothing away, so nothing is written back and the caret stays.
  it('keeps the spaces typed around an address and judges the address inside them', async () => {
    const { input, model, message } = await typed('  x@example.com ');
    expect(input.value).toBe('  x@example.com ');
    expect(model).toBe('  x@example.com ');
    expect(message).toBeUndefined();
  });

  // OI-E1: the raw text reaches the rules in every browser.
  it.each(['ana@bücher.example', 'aña@example.com', 'ana', 'ana@', '@example.com', 'a b@example.com'])(
    'refuses %s',
    async (value) => expect((await typed(value)).message).toBe(EMAIL_FORMAT),
  );

  it.each(['ana@xn--bcher-kva.example', 'x@localhost', "o'brien+1@mail.example.co.uk"])(
    'looks up %s',
    async (value) => {
      expect((await typed(value)).message).toBeUndefined();
    },
  );

  it('asks for an address when there are only spaces', async () => {
    expect((await typed('   ')).message).toBe('Enter your email address');
  });
});
