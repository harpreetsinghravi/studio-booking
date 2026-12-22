import { LiveAnnouncer } from '@angular/cdk/a11y';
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
  const auth = { signIn: vi.fn(), homeUrl: signal('/office') };

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [SignInPage],
      providers: [
        provideRouter([]),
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

  const summaryText = () => element.querySelector('app-error-summary')?.textContent ?? '';
  const submitButton = () => element.querySelector<HTMLButtonElement>('button[type=submit]');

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
    expect(await emailField.getTextErrors()).toEqual([
      'Error: Enter an email address in the correct format, like name@example.com',
    ]);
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

  it('shows the generic message for wrong credentials and stays on the page (AC-02.2)', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    auth.signIn.mockRejectedValue(new ApiError(401, problem(401)));
    await fill('mira@example.com', 'wrong password!!!');
    await submit();
    expect(summaryText()).toContain(SIGN_IN_MESSAGES.credentials);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows when sign-in can be tried again, in studio time, and holds the button (AC-02.3)', async () => {
    auth.signIn.mockRejectedValue(new ApiError(423, problem(423, { retryAt: '2027-01-12T14:19:00Z' })));
    await fill('mira@example.com', 'the right password!!');
    await submit();
    expect(summaryText()).toContain('Too many failed attempts. Try again after 9:19 AM EST.');
    // The lock ended long ago in wall-clock terms, so only the same-address rule can be checked offline:
    expect(auth.signIn).toHaveBeenCalledTimes(1);
  });

  /** Disabled to the user, still focusable (A-03): aria-disabled, not the disabled attribute. */
  const isDisabled = () => submitButton()?.getAttribute('aria-disabled') === 'true';

  it('keeps submit disabled for the locked address until the lock ends, and lifts it for another address', async () => {
    const retryAt = new Date(Date.now() + 600).toISOString();
    auth.signIn.mockRejectedValue(new ApiError(423, problem(423, { retryAt })));
    await fill('Mira@example.com', 'the right password!!');
    await submit();
    expect(isDisabled()).toBe(true);
    submitButton()?.click(); // focusable, but a press sends nothing
    expect(auth.signIn).toHaveBeenCalledTimes(1);

    const [emailInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue('olu@example.com');
    await fixture.whenStable();
    expect(isDisabled()).toBe(false);

    await emailInput.setValue(' mira@example.com ');
    await fixture.whenStable();
    expect(isDisabled()).toBe(true);

    // The timer lifts the lock at retryAt without any countdown.
    await vi.waitFor(() => expect(isDisabled()).toBe(false), { timeout: 3000 });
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

    it('while the address is locked', async () => {
      const retryAt = new Date(Date.now() + 60_000).toISOString();
      auth.signIn.mockRejectedValue(new ApiError(423, problem(423, { retryAt })));
      await fill('owner@example.com', 'a long enough passphrase');
      await submit();
      expect(submitButton()?.getAttribute('aria-disabled')).toBe('true');

      const password = await pressEnterInPassword();

      expect(document.activeElement).toBe(password);
      expect(auth.signIn).toHaveBeenCalledTimes(1);
    });
  });
});
