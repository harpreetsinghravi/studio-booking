import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import type { LinkPurpose } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ShellState } from '../../core/layout/shell-state';
import { StudioStore } from '../../core/studio/studio-store';
import { LinkStatus, SetPasswordStore } from './set-password-store';
import { SetPasswordPage } from './set-password-page';

describe('SetPasswordPage', () => {
  const status = signal<LinkStatus>('VALID');
  const purpose = signal<LinkPurpose | null>('SET_PASSWORD');
  const store = {
    status,
    purpose,
    isStaffLink: () => purpose() === 'SET_PASSWORD',
    check: vi.fn(),
    setPassword: vi.fn(),
  };
  const fragment$ = new BehaviorSubject<string | null>('token=tok-123');
  const shell = { setPlainHeader: vi.fn() };
  const auth = { isAuthenticated: signal(false), signOut: vi.fn().mockResolvedValue(undefined) };
  let element: HTMLElement;
  let loader: HarnessLoader;
  let fixture: ReturnType<typeof TestBed.createComponent<SetPasswordPage>>;

  beforeEach(async () => {
    vi.clearAllMocks();
    status.set('VALID');
    auth.isAuthenticated.set(false);
    purpose.set('SET_PASSWORD');
    fragment$.next('token=tok-123');
    TestBed.configureTestingModule({
      imports: [SetPasswordPage],
      providers: [
        provideRouter([]),
        { provide: SetPasswordStore, useValue: store },
        { provide: ShellState, useValue: shell },
        { provide: AuthStore, useValue: auth },
        {
          provide: StudioStore,
          useValue: { name: signal('Fig Street Pottery'), details: signal({ phone: '(212) 555-0147' }) },
        },
        { provide: ActivatedRoute, useValue: { fragment: fragment$ } },
      ],
    });
    fixture = TestBed.createComponent(SetPasswordPage);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  async function fill(password: string, confirm: string) {
    const [a, b] = await loader.getAllHarnesses(MatInputHarness);
    await a.setValue(password);
    await b.setValue(confirm);
  }
  async function submit() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  const summary = () => element.querySelector('app-error-summary')?.textContent ?? '';

  it('reads the token from the URL fragment and checks it', () => {
    expect(store.check).toHaveBeenCalledWith('tok-123');
  });

  it('ignores a token that is not in the fragment', async () => {
    fragment$.next(null);
    await fixture.whenStable();
    expect(store.check).toHaveBeenLastCalledWith(null);
  });

  it('uses the plain header for a staff link', () => {
    expect(shell.setPlainHeader).toHaveBeenCalledWith(true);
  });

  it('welcomes a staff invitee', () => {
    expect(element.textContent).toContain('Welcome. Choose a password to finish setting up your account.');
  });

  it('refuses a short password with the counted rule (AC-06.6 wording)', async () => {
    await fill('too short', 'too short');
    await submit();
    const [field] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await field.getTextErrors()).toEqual(['Error: Use at least 15 characters']);
    expect(store.setPassword).not.toHaveBeenCalled();
  });

  it('refuses a password longer than 64 characters', async () => {
    await fill('x'.repeat(65), 'x'.repeat(65));
    await submit();
    expect(summary()).toContain('Use 64 characters or fewer');
  });

  it('counts characters, not UTF-16 units', async () => {
    store.setPassword.mockResolvedValue(null);
    const fifteen = '😀'.repeat(15); // 30 UTF-16 units, 15 characters
    await fill(fifteen, fifteen);
    await submit();
    expect(store.setPassword).toHaveBeenCalledWith('tok-123', fifteen);
  });

  it('refuses mismatching passwords', async () => {
    await fill('terracotta glaze kiln 22', 'terracotta glaze kiln 23');
    await submit();
    expect(summary()).toContain('The passwords don’t match');
    expect(store.setPassword).not.toHaveBeenCalled();
  });

  it('sends the new password and the token when valid (AC-03.2)', async () => {
    store.setPassword.mockResolvedValue(null);
    await fill('terracotta glaze kiln 22', 'terracotta glaze kiln 22');
    await submit();
    expect(store.setPassword).toHaveBeenCalledWith('tok-123', 'terracotta glaze kiln 22');
  });

  it('shows the common-password refusal on the field (AC-03.3)', async () => {
    store.setPassword.mockResolvedValue({
      fieldErrors: [{ field: 'newPassword', code: 'common-password', message: 'server text' }],
    });
    await fill('password1234567', 'password1234567');
    await submit();
    const [field] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await field.getTextErrors()).toEqual(['Error: That password is too common. Try a few unrelated words.']);
    expect(summary()).toContain('That password is too common. Try a few unrelated words.');
  });

  it('shows a plain failure at form level when saving fails', async () => {
    store.setPassword.mockResolvedValue({
      fieldErrors: [],
      message: 'We couldn’t save your password. Nothing was changed. Try again.',
    });
    await fill('terracotta glaze kiln 22', 'terracotta glaze kiln 22');
    await submit();
    expect(summary()).toContain('Nothing was changed');
  });

  it('toggles both fields with one button', async () => {
    const inputs = [...element.querySelectorAll('input')];
    expect(inputs.map((i) => i.type)).toEqual(['password', 'password']);
    element.querySelector<HTMLButtonElement>('button[aria-pressed]')?.click();
    await fixture.whenStable();
    expect([...element.querySelectorAll('input')].map((i) => i.type)).toEqual(['text', 'text']);
  });

  it.each([
    ['EXPIRED', 'This link has expired', 'the person who runs the system for a new one'],
    ['USED', 'This link no longer works', 'It can only be used once.'],
    ['SUPERSEDED', 'This link has been replaced', 'A newer link was sent to you'],
    ['INVALID', 'This link isn’t valid', 'Check that you opened the whole link'],
    ['done', 'Your account is ready', 'You can sign in now.'],
    ['checking', 'Set your password', 'Checking your link…'],
  ] as const)('shows the %s state', async (state, heading, text) => {
    status.set(state);
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toContain(heading);
    expect(element.textContent).toContain(text);
    expect(element.querySelector('form')).toBeNull();
  });

  it('offers customers their own wording after a reset', async () => {
    purpose.set('RESET_PASSWORD');
    status.set('done');
    await fixture.whenStable();
    expect(element.textContent).toContain('Your password is changed');
    expect(element.textContent).toContain('Your other sessions were signed out.');
  });

  it('offers the studio phone number on an invalid link (SCR-07)', async () => {
    status.set('INVALID');
    await fixture.whenStable();
    const phone = (fixture.nativeElement as HTMLElement).querySelector('a.phone');
    expect(phone?.getAttribute('href')).toBe('tel:2125550147');
    expect(phone?.textContent?.trim()).toBe('(212) 555-0147');
  });

  it('replaces the "Error:" title with the new page’s title after a successful save (Q2-N03)', async () => {
    // The page asks for the h1 inside <main>, which the shell provides in the app.
    const main = document.createElement('main');
    main.append(element);
    document.body.append(main);
    await submit();
    expect(document.title).toBe('Error: Set your password | Fig Street Pottery');
    store.setPassword.mockImplementation(async () => {
      status.set('done');
      return null;
    });
    await fill('a long enough passphrase', 'a long enough passphrase');
    await submit();
    expect(document.title).toBe('Your account is ready | Fig Street Pottery');
    main.remove();
  });

  it('sends the password again when asked after a failed save, without any edit (F-02)', async () => {
    store.setPassword.mockResolvedValue({ fieldErrors: [], message: 'We couldn’t save your password.' });
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await fill('a long enough passphrase', 'a long enough passphrase');
    await submit();
    await submit();
    expect(store.setPassword).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledWith('Saving…', 'polite');
  });

  it('ends another person’s session before going to sign in (F-06)', async () => {
    auth.isAuthenticated.set(true);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    status.set('done');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('a[href="/sign-in"]')).toBeNull();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('section button')?.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('offers a new link when a reset link has expired (AC-06.4)', async () => {
    purpose.set('RESET_PASSWORD');
    status.set('EXPIRED');
    await fixture.whenStable();
    expect(element.textContent).toContain('Reset links work for 60 minutes.');
    expect(element.querySelector('a[href="/forgot-password"]')?.textContent?.trim()).toBe('Ask for a new link');
    expect(document.title).toBe('This link has expired | Fig Street Pottery');
  });

  it('offers no new link for an expired invitation (DI-12)', async () => {
    status.set('EXPIRED');
    await fixture.whenStable();
    expect(element.querySelector('a[href="/forgot-password"]')).toBeNull();
  });

  it('sends someone whose save may have happened to sign in (R-6)', async () => {
    purpose.set('RESET_PASSWORD');
    status.set('maybe-saved');
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toBe('Your password may already be changed');
    expect(element.textContent).toContain('Try signing in.');
    expect(element.textContent).not.toContain('Nothing was changed');
    expect(element.querySelector('a[href="/sign-in"]')).not.toBeNull();
    expect(element.querySelector('a[href="/forgot-password"]')).not.toBeNull();
  });

  it('offers a new link for a used one (AC-06.5)', async () => {
    status.set('USED');
    await fixture.whenStable();
    expect(element.querySelector('a[href="/forgot-password"]')).not.toBeNull();
  });

  it('keeps the busy button focusable and sends once (A-03)', async () => {
    store.setPassword.mockReturnValue(new Promise(() => undefined));
    await fill('a long enough passphrase', 'a long enough passphrase');
    const button = element.querySelector<HTMLButtonElement>('button[type=submit]') as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(store.setPassword).toHaveBeenCalledTimes(1);
  });

  it('focuses the heading of what a new check found (A-02)', async () => {
    const main = document.createElement('main');
    main.append(element);
    document.body.append(main);
    status.set('unavailable');
    await fixture.whenStable();
    store.check.mockImplementation(async () => {
      status.set('checking');
      await new Promise((resolve) => setTimeout(resolve));
      status.set('unavailable');
    });
    element.querySelector<HTMLButtonElement>('section button')?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await fixture.whenStable();
    expect(document.activeElement?.tagName).toBe('H1');
    expect(document.activeElement?.textContent).toBe('We couldn’t check your link');
    main.remove();
  });

  it('checks the link again when asked', async () => {
    status.set('unavailable');
    await fixture.whenStable();
    store.check.mockClear();
    element.querySelector<HTMLButtonElement>('section button')?.click();
    expect(store.check).toHaveBeenCalledWith('tok-123');
  });
});
