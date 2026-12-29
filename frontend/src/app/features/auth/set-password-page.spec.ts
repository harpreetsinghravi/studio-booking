import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
import type { LinkPurpose } from '../../api/types.gen';
import { client } from '../../api/client.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ReturnClass } from '../../core/auth/return-class';
import { ShellState } from '../../core/layout/shell-state';
import { StudioStore } from '../../core/studio/studio-store';
import { LINK_REQUESTED, LinkStatus, RESEND_FAILED, SetPasswordStore } from './set-password-store';
import { SetPasswordPage } from './set-password-page';

describe('SetPasswordPage', () => {
  const status = signal<LinkStatus>('VALID');
  const purpose = signal<LinkPurpose | null>('SET_PASSWORD');
  const email = signal<string | null>(null);
  const store = {
    status,
    purpose,
    email,
    isStaffLink: () => purpose() === 'SET_PASSWORD',
    isSignUpLink: () => purpose() === 'CONFIRM_EMAIL',
    check: vi.fn(),
    withoutLink: vi.fn(),
    setPassword: vi.fn(),
    sendNewLink: vi.fn(),
  };
  const fragment$ = new BehaviorSubject<string | null>('token=tok-123');
  const shell = { setPlainHeader: vi.fn() };
  const auth = {
    user: signal(null),
    isAuthenticated: signal(false),
    isStaff: () => false,
    signOut: vi.fn().mockResolvedValue(undefined),
  };
  let element: HTMLElement;
  let loader: HarnessLoader;
  let fixture: ReturnType<typeof TestBed.createComponent<SetPasswordPage>>;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    store.check.mockReset();
    store.setPassword.mockReset();
    status.set('VALID');
    auth.isAuthenticated.set(false);
    purpose.set('SET_PASSWORD');
    email.set(null);
    fragment$.next('token=tok-123');
    TestBed.configureTestingModule({
      imports: [SetPasswordPage],
      providers: [
        provideRouter([]),
        { provide: ShellState, useValue: shell },
        { provide: AuthStore, useValue: auth },
        {
          provide: StudioStore,
          useValue: { name: signal('Fig Street Pottery'), details: signal({ phone: '(212) 555-0147' }) },
        },
        { provide: ActivatedRoute, useValue: { fragment: fragment$ } },
      ],
    });
    TestBed.overrideProvider(SetPasswordStore, { useValue: store });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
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

  it('takes the token out of the address at once, and keeps it for the save', () => {
    expect(navigate).toHaveBeenCalledWith('/set-password', { replaceUrl: true });
  });

  it('keeps the link when the address loses its fragment, and checks a new one pasted in', async () => {
    fragment$.next(null);
    await fixture.whenStable();
    expect(store.check).toHaveBeenCalledTimes(1);
    fragment$.next('token=tok-456');
    await fixture.whenStable();
    expect(store.check).toHaveBeenLastCalledWith('tok-456');
  });

  it('ignores a token that is not in the fragment', async () => {
    fixture.destroy();
    store.check.mockClear();
    fragment$.next(null);
    const bare = TestBed.createComponent(SetPasswordPage);
    await bare.whenStable();
    expect(store.check).not.toHaveBeenCalled();
    expect(store.withoutLink).toHaveBeenCalledOnce();
  });

  it.each(['', 'tok-123', 'token='])('takes the fragment "%s" for a link that was cut off', async (fragment) => {
    fragment$.next(fragment);
    await fixture.whenStable();
    expect(store.check).toHaveBeenLastCalledWith('');
    expect(store.withoutLink).not.toHaveBeenCalled();
  });

  it('asks to open the emailed link again when the address holds none (OI-H6)', async () => {
    status.set('no-link');
    await fixture.whenStable();
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(element.querySelector('h1')?.textContent).toBe('Open the link in your email again');
    expect(document.title).toBe('Open the link in your email again | Fig Street Pottery');
    expect(text).toContain('This page only works when it’s opened from the link in our email.');
    expect(text).toContain('If you’ve already chosen a password, sign in.');
    expect(text).toContain('Still stuck? Call the studio on (212) 555-0147.');
    expect(text).not.toContain('valid');
    expect(element.querySelector('a[href="/sign-in"]')?.textContent).toBe('sign in');
    expect(element.querySelector('a.phone')?.getAttribute('href')).toBe('tel:2125550147');
    expect(element.querySelector('form')).toBeNull();
  });

  it('ends another person’s session before sign-in from an address without a link (F-06)', async () => {
    auth.isAuthenticated.set(true);
    status.set('no-link');
    await fixture.whenStable();
    expect(element.querySelector('a[href="/sign-in"]')).toBeNull();
    element.querySelector<HTMLButtonElement>('section button')?.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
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
    ['INVALID', 'This link isn’t valid', 'Open the link in the email again'],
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

  it.each(['SET_PASSWORD', 'CONFIRM_EMAIL'] as const)(
    'does not call a first password changed (%s, N9)',
    async (kind) => {
      purpose.set(kind);
      status.set('maybe-saved');
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toBe('Your password may already be set');
    },
  );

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

  describe('a sign-up link (AC-16.1 to AC-16.4)', () => {
    const line =
      'By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice.';
    const squashed = () => element.textContent?.replace(/\s+/g, ' ') ?? '';

    async function signUpLink(state: LinkStatus = 'VALID') {
      purpose.set('CONFIRM_EMAIL');
      email.set(state === 'VALID' ? 'eve@example.com' : null);
      status.set(state);
      await fixture.whenStable();
    }

    it('shows the whole address as text, and to password managers only as the user name', async () => {
      await signUpLink();
      const input = element.querySelector('#set-password-email') as HTMLInputElement;
      expect(input.value).toBe('eve@example.com');
      expect(input.readOnly).toBe(true);
      expect(input.autocomplete).toBe('username');
      // For password managers: neither reached by Tab nor read out a second time (N1).
      expect(input.tabIndex).toBe(-1);
      expect(input.getAttribute('aria-hidden')).toBe('true');
      expect(element.querySelector('p.account-label')?.textContent).toBe('Email address');
      expect(element.querySelector('p.account-address')?.textContent).toBe('eve@example.com');
      expect(shell.setPlainHeader).toHaveBeenLastCalledWith(false);
      expect(squashed()).toContain('If not, close this page: nothing happens until a password is set.');
      expect(squashed()).toContain('Someone used this address to sign up at');
      expect(squashed()).not.toContain('Welcome.');
    });

    it('states the 18+ confirmation and the terms before the button, as its description (AC-16.1)', async () => {
      await signUpLink();
      expect(squashed()).toContain(line);
      const consent = element.querySelector('#set-password-consent') as HTMLElement;
      const button = element.querySelector('button[type=submit]') as HTMLElement;
      expect(consent.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button.getAttribute('aria-describedby')).toBe('set-password-consent');
      expect([...consent.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.target])).toEqual([
        ['/terms', '_blank'],
        ['/privacy', '_blank'],
      ]);
    });

    it.each(['RESET_PASSWORD', 'SET_PASSWORD'] as const)(
      'shows the address but not the line for a %s link',
      async (other) => {
        purpose.set(other);
        email.set('ana@example.com');
        await fixture.whenStable();
        expect((element.querySelector('#set-password-email') as HTMLInputElement).value).toBe('ana@example.com');
        expect(element.querySelector('#set-password-consent')).toBeNull();
        expect(squashed()).not.toContain('18 or older');
      },
    );

    it('leads back to the class after the password is set (FR-19)', async () => {
      fixture.destroy();
      TestBed.inject(ReturnClass).remember({ path: '/classes/k1', title: 'Pinch pots' });
      purpose.set('CONFIRM_EMAIL');
      status.set('done');
      const next = TestBed.createComponent(SetPasswordPage);
      await next.whenStable();
      const root = next.nativeElement as HTMLElement;
      expect(root.querySelector('h1')?.textContent).toBe('Your account is ready');
      expect(root.querySelector('section a')?.getAttribute('href')).toBe('/sign-in?return=%2Fclasses%2Fk1');
      TestBed.inject(ReturnClass).forget();
    });

    it('says an already used link’s account is ready (AC-16.4)', async () => {
      await signUpLink('USED');
      expect(element.querySelector('h1')?.textContent).toBe('Your account is ready');
      expect(element.textContent).toContain('You’ve already chosen a password.');
      expect(element.querySelector('a[href="/sign-in"]')).not.toBeNull();
      expect(element.querySelector('a[href="/forgot-password"]')?.textContent?.trim()).toBe('Forgot your password?');
    });

    it.each([
      ['EXPIRED', 'Sign-up links work for 24 hours.'],
      ['SUPERSEDED', 'Use the most recent email.'],
    ] as const)('offers a new link for a dead one (%s), and keeps the focus on the button', async (state, text) => {
      await signUpLink(state);
      expect(element.textContent).toContain(text);
      expect(element.querySelector('#set-password-email')).toBeNull();
      expect(store.setPassword).not.toHaveBeenCalled();
      let answer: (message: string) => void = () => undefined;
      store.sendNewLink.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
      document.body.append(element);
      const button = [...element.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Send a new link',
      ) as HTMLButtonElement;
      button.focus();
      button.click();
      await fixture.whenStable();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      expect(store.sendNewLink).toHaveBeenCalledExactlyOnceWith('tok-123');
      answer(LINK_REQUESTED);
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(element.querySelector('[role=status].resent')?.textContent).toContain('We’ve got your request');
      expect(element.querySelector('.resent')?.classList).not.toContain('failed');
      expect(document.activeElement).toBe(button);
      // A newer email is waiting for a replaced link: asking for yet another is the second thing to try (N5).
      expect(button.classList.contains('mat-mdc-unelevated-button')).toBe(state === 'EXPIRED');
      store.sendNewLink.mockResolvedValue(RESEND_FAILED);
      button.click();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(element.querySelector('.resent')?.classList).toContain('failed');
      element.remove();
    });

    it('offers to sign up again for a link it does not know', async () => {
      purpose.set(null);
      status.set('INVALID');
      await fixture.whenStable();
      expect(element.querySelector('a[href="/sign-up"]')?.textContent).toBe('sign up again');
    });
  });
});

// With the real store: what an answer that comes late may do (nothing).
describe('SetPasswordPage, late answers', () => {
  const fragment$ = new BehaviorSubject<string | null>(null);
  const TOKEN = 'a'.repeat(43);
  const wait = () => new Promise((resolve) => setTimeout(resolve));
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<SetPasswordPage>>;
  let element: HTMLElement;

  async function settle() {
    await wait();
    TestBed.tick();
    await wait();
  }

  beforeEach(async () => {
    fragment$.next(`token=${TOKEN}`);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { fragment: fragment$ } },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(SetPasswordPage);
    element = fixture.nativeElement;
    document.body.append(element);
    await settle();
  });

  afterEach(() => {
    element.remove();
    // The page asks for the studio's details; nothing else may be left open.
    backend.match('/api/v1/studio');
    backend.verify();
  });

  const answer = (url: string) => backend.expectOne(`/api/v1/auth/${url}`);

  async function open(state = 'VALID') {
    answer('link-checks').flush({ state, purpose: 'CONFIRM_EMAIL', email: 'eve@example.com' });
    await settle();
  }

  async function choose() {
    for (const id of ['set-password-new', 'set-password-confirm']) {
      const input = element.querySelector(`#${id}`) as HTMLInputElement;
      input.value = 'a long enough passphrase';
      input.dispatchEvent(new Event('input'));
    }
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await settle();
  }

  it('only checks a link that is opened: nothing else is sent', async () => {
    await open();
    backend.expectNone('/api/v1/auth/password-sets');
    expect(element.querySelector('h1')?.textContent).toBe('Set your password');
  });

  it('sets the first password and says the account is ready (AC-16.1)', async () => {
    await open();
    await choose();
    const sent = answer('password-sets');
    expect(sent.request.body).toEqual({ token: TOKEN, newPassword: 'a long enough passphrase' });
    sent.flush(null, { status: 204, statusText: 'x' });
    await settle();
    expect(document.activeElement?.textContent).toBe('Your account is ready');
  });

  it.each([204, 500])('leaves the next page alone when a save answers %i after it has gone', async (status) => {
    await open();
    await choose();
    const sent = answer('password-sets');
    fixture.destroy();
    document.title = 'Elsewhere';
    sent.flush(null, { status, statusText: 'x' });
    await settle();
    if (status === 500) answer('link-checks').flush({ state: 'USED', purpose: 'CONFIRM_EMAIL' });
    await settle();
    expect(document.title).toBe('Elsewhere');
  });

  it('sends nothing for an address without a link, and checks one pasted in afterwards (OI-H6)', async () => {
    await open();
    fixture.destroy();
    fragment$.next(null);
    const bare = TestBed.createComponent(SetPasswordPage);
    const root = bare.nativeElement as HTMLElement;
    document.body.append(root);
    await settle();
    backend.expectNone('/api/v1/auth/link-checks');
    expect(root.querySelector('h1')?.textContent).toBe('Open the link in your email again');
    fragment$.next(`token=${TOKEN}`);
    await settle();
    await open();
    expect(document.activeElement?.textContent).toBe('Set your password');
    root.remove();
  });

  it('says nothing about an old link’s save once another link is open', async () => {
    await open();
    await choose();
    const late = answer('password-sets');
    fragment$.next(`token=${'b'.repeat(43)}`);
    await settle();
    await open('SUPERSEDED');
    late.flush(null, { status: 204, statusText: 'x' });
    await settle();
    expect(element.querySelector('h1')?.textContent).toBe('This link has been replaced');
  });

  it('drops what asking for a new link answered once another link is open', async () => {
    await open('EXPIRED');
    element.querySelector<HTMLButtonElement>('section button')?.click();
    await settle();
    const late = answer('email-confirmations/resend');
    fragment$.next(`token=${'b'.repeat(43)}`);
    await settle();
    await open('EXPIRED');
    late.flush(null, { status: 202, statusText: 'x' });
    await settle();
    expect(element.querySelector('.resent')?.textContent?.trim()).toBe('');
  });
});
