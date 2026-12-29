import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideAppInitializer, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { Router, provideRouter } from '@angular/router';
import type { ProblemDetail } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { focusClickedControls } from '../../core/layout/focus-clicked-control';
import { StudioStore } from '../../core/studio/studio-store';
import { SIGN_IN_MESSAGES, SignInPage } from './sign-in-page';

const problem = (status: number, extra: Partial<ProblemDetail> = {}): ProblemDetail => ({
  type: 'https://example.test/problems/x',
  title: 'x',
  status,
  ...extra,
});

describe('SignInPage', () => {
  let loader: HarnessLoader;
  let element: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<SignInPage>>;
  const auth = { signIn: vi.fn(), homeUrl: signal('/office'), isStaff: signal(true) };

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [SignInPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAppInitializer(focusClickedControls),
        { provide: AuthStore, useValue: auth },
        { provide: StudioStore, useValue: { name: signal('Fig Street Pottery') } },
      ],
    });
    fixture = TestBed.createComponent(SignInPage);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  async function fill(email: string, password: string) {
    const [emailInput, passwordInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue(email);
    await passwordInput.setValue(password);
  }

  async function submit() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  it.each([true, false])('says after signing out that it happened (signed out: %s)', async (after) => {
    vi.spyOn(TestBed.inject(Location), 'getState').mockReturnValue(after ? { signedOut: true } : null);
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    const page = TestBed.createComponent(SignInPage);
    await page.whenStable();
    expect(page.nativeElement.textContent.includes('You’ve been signed out.')).toBe(after);
    expect(announce.mock.calls.some(([said]) => said === 'You’ve been signed out.')).toBe(after);
  });

  it('says it once: the entry keeps the router’s state, and Back or a reload finds no message (r2)', async () => {
    const location = TestBed.inject(Location);
    location.replaceState('/sign-in', '', { signedOut: true, navigationId: 3 });
    const first = TestBed.createComponent(SignInPage);
    await first.whenStable();
    expect(first.nativeElement.textContent).toContain('You’ve been signed out.');
    expect(location.getState()).toEqual({ navigationId: 3 });
    const again = TestBed.createComponent(SignInPage);
    await again.whenStable();
    expect(again.nativeElement.textContent).not.toContain('You’ve been signed out.');
  });

  const summaryText = () => element.querySelector('app-error-summary')?.textContent ?? '';
  const submitButton = () => element.querySelector<HTMLButtonElement>('button[type=submit]');

  it.each(['refused', 'signed in'])(
    'does nothing to the next page when the answer comes after leaving (%s)',
    async (answer) => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      let settle = (): void => undefined;
      auth.signIn.mockReturnValueOnce(
        new Promise<void>((resolve, reject) => {
          settle = () => (answer === 'refused' ? reject(new ApiError(401, problem(401))) : resolve());
        }),
      );
      await fill('mira@example.com', 'secret-password');
      await submit();
      fixture.destroy();
      document.title = 'Forgot your password?';
      settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(document.title).toBe('Forgot your password?');
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it('tells everyone how to finish a sign-up (AC-16.6, AC-18.3)', () => {
    const line = element.querySelector('.just-signed-up');
    expect(line?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Just signed up? Use the link in our email to choose a password. No email? Ask for a new link.',
    );
    expect(line?.querySelector('a')?.getAttribute('href')).toBe('/forgot-password');
  });

  it('shows no errors before the user submits', async () => {
    for (const field of await loader.getAllHarnesses(MatFormFieldHarness)) {
      expect(await field.hasErrors()).toBe(false);
    }
  });

  it('shows required errors and an error summary after an empty submit', async () => {
    await submit();
    const [emailField, passwordField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['Error: Enter your email address']);
    expect(await passwordField.getTextErrors()).toEqual(['Error: Enter your password']);
    expect(summaryText()).toContain('There is a problem');
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('shows a format error after blur once a value is entered', async () => {
    const [emailInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue('not-an-email');
    await emailInput.blur();
    const [emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['Error: Enter an email address like name@example.com']);
  });

  it('takes a customer to their own page when the return path is in the back office', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    auth.isStaff.set(false);
    auth.homeUrl.set('/my/bookings');
    fixture.componentRef.setInput('return', '/office/staff');
    auth.signIn.mockResolvedValue(undefined);
    await fill('ana@example.com', 'a long enough passphrase');
    await submit();
    auth.isStaff.set(true);
    auth.homeUrl.set('/office');
    expect(navigate).toHaveBeenCalledWith('/my/bookings');
  });

  it('signs in and goes to the safe return path', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture.componentRef.setInput('return', '/office/staff');
    auth.signIn.mockResolvedValue(undefined);
    await fill('owner@example.com', 'a long enough passphrase');
    await submit();
    expect(auth.signIn).toHaveBeenCalledWith({ email: 'owner@example.com', password: 'a long enough passphrase' });
    expect(navigate).toHaveBeenCalledWith('/office/staff');
  });

  it('ignores an unsafe return path and goes home (open-redirect safety)', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture.componentRef.setInput('return', '//evil.example/office');
    auth.signIn.mockResolvedValue(undefined);
    await fill('owner@example.com', 'a long enough passphrase');
    await submit();
    expect(navigate).toHaveBeenCalledWith('/office');
  });

  it('asks the visitor to sign in when sent here from another page (AC-02.6)', async () => {
    expect(element.querySelector('.notice')).toBeNull();
    fixture.componentRef.setInput('return', '/office');
    await fixture.whenStable();
    expect(element.querySelector('.notice')?.textContent).toContain('Sign in to continue.');
  });

  it.each([401, 400])(
    'shows the generic message for wrong credentials and stays on the page (AC-02.2): %i',
    async (status) => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      auth.signIn.mockRejectedValue(new ApiError(status, problem(status)));
      await fill('mira@example.com', 'wrong password!!!');
      await submit();
      expect(summaryText()).toContain(SIGN_IN_MESSAGES.credentials);
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  const locked = (retryAt?: string) => new ApiError(423, problem(423, retryAt ? { retryAt } : {}));
  const lockedUntil = (time: string) =>
    `Too many failed attempts. Try again after ${time}, or reset your password to sign in sooner.`;
  const summaryLine = () => element.querySelector('app-error-summary li')?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows when sign-in can be tried again, in studio time, and offers the reset (AC-02.3)', async () => {
    auth.signIn.mockRejectedValue(locked('2027-01-12T14:19:00Z'));
    await fill('mira@example.com', 'the right password!!');
    await submit();
    expect(summaryLine()).toBe(lockedUntil('9:19 AM EST'));
    const reset = element.querySelector<HTMLAnchorElement>('app-error-summary li a');
    expect(reset?.textContent).toBe('reset your password');
    expect(reset?.getAttribute('href')).toBe('/forgot-password');
    expect(reset?.getAttribute('target')).toBeNull();
  });

  it('keeps submit enabled during a lock: the server decides, and a refusal shows the current time', async () => {
    auth.signIn
      .mockRejectedValueOnce(locked('2027-01-12T14:19:00Z'))
      .mockRejectedValueOnce(locked('2027-01-12T14:34:00Z'))
      .mockResolvedValueOnce(undefined);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await fill('mira@example.com', 'the right password!!');
    await submit();
    expect(submitButton()?.getAttribute('aria-disabled')).not.toBe('true');
    expect(submitButton()?.disabled).toBe(false);

    await submit();
    expect(summaryLine()).toBe(lockedUntil('9:34 AM EST'));

    // The lock was ended meanwhile (a reset in another tab): the same form signs in.
    await submit();
    expect(auth.signIn).toHaveBeenCalledTimes(3);
    expect(navigate).toHaveBeenCalledWith('/office');
  });

  it('still offers the reset when the server names no time', async () => {
    auth.signIn.mockRejectedValue(locked());
    await fill('mira@example.com', 'the right password!!');
    await submit();
    expect(summaryLine()).toBe(
      'Too many failed attempts. Try again in 15 minutes, or reset your password to sign in sooner.',
    );
  });

  it('says so when the connection is rate limited', async () => {
    auth.signIn.mockRejectedValue(new ApiError(429, problem(429)));
    await fill('mira@example.com', 'whatever password!');
    await submit();
    expect(summaryText()).toContain(SIGN_IN_MESSAGES.rateLimited);
  });

  it('says so when the server is unavailable and keeps what was typed', async () => {
    auth.signIn.mockRejectedValue(new ApiError(500, problem(500)));
    await fill('mira@example.com', 'whatever password!');
    await submit();
    expect(summaryText()).toContain(SIGN_IN_MESSAGES.unavailable);
    const [emailInput] = await loader.getAllHarnesses(MatInputHarness);
    expect(await emailInput.getValue()).toBe('mira@example.com');
  });

  it('sends the sign-in again after a failed request, without any edit (F-02)', async () => {
    auth.signIn.mockRejectedValue(new ApiError(0, null));
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await fill('owner@example.com', 'a password');
    await submit();
    await submit();
    expect(auth.signIn).toHaveBeenCalledTimes(2);
    expect(summaryText()).toContain(SIGN_IN_MESSAGES.unavailable);
    expect(announce).toHaveBeenCalledWith('Signing in…', 'polite');
  });

  it.each([
    [1, SIGN_IN_MESSAGES.stillChecking],
    [60, SIGN_IN_MESSAGES.rateLimited],
    [undefined, SIGN_IN_MESSAGES.rateLimited],
  ])('words a 429 by how long the wait is (Retry-After %s)', async (retryAfter, message) => {
    auth.signIn.mockRejectedValue(new ApiError(429, problem(429), retryAfter));
    await fill('owner@example.com', 'a password');
    await submit();
    expect(summaryText()).toContain(message);
  });

  // Enter in a field: the browser clicks the submit button (`detail` 0), also while it is only aria-disabled.
  describe('Enter in a field keeps focus there', () => {
    async function pressEnterInPassword(): Promise<HTMLElement> {
      document.body.appendChild(element);
      const password = element.querySelector('#sign-in-password') as HTMLElement;
      password.focus();
      submitButton()?.click();
      return password;
    }

    it('while the sign-in is being sent', async () => {
      auth.signIn.mockReturnValue(new Promise(() => undefined));
      await fill('owner@example.com', 'a long enough passphrase');
      await submit();
      expect(submitButton()?.getAttribute('aria-disabled')).toBe('true');

      const password = await pressEnterInPassword();

      expect(document.activeElement).toBe(password);
      expect(auth.signIn).toHaveBeenCalledTimes(1);
    });
  });
});
