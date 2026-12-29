import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { client } from '../../api/client.gen';
import type { CurrentUser } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { StudioStore } from '../../core/studio/studio-store';
import { ConfirmEmailPage } from './confirm-email-page';

const TOKEN = 'e'.repeat(43);

describe('ConfirmEmailPage (SCR-05; US-34)', () => {
  let backend: HttpTestingController;
  let element: HTMLElement;
  let fragment: BehaviorSubject<string | null>;
  let navigate: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;
  const user = signal<CurrentUser | null>(null);
  const auth = {
    user,
    isAuthenticated: () => user() !== null,
    isStaff: () => user()?.role === 'TEACHER',
    isCustomer: () => user()?.role === 'CUSTOMER',
    refresh: vi.fn().mockResolvedValue(true),
    clear: vi.fn(),
    signedOutHere: () => false,
  };

  async function settle() {
    for (let round = 0; round < 5; round++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }
  async function take(path: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= backend.match((request) => request.url.endsWith(path))[0];
      expect(found, path).toBeDefined();
    });
    return found as TestRequest;
  }
  const answer = async (path: string, status: number, body: object | null) => {
    (await take(path)).flush(body, { status, statusText: 'x' });
    await settle();
  };
  const refuse = (status: number, slug: string) =>
    answer('/email-confirmations', status, { type: `x/${slug}`, title: 'x', status });
  const state = (value: string, purpose: string | null = 'CHANGE_EMAIL') =>
    answer('/link-checks', 200, purpose ? { state: value, purpose } : { state: value });

  async function render(value: string | null = `token=${TOKEN}`) {
    fragment = new BehaviorSubject(value);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthStore, useValue: auth },
        { provide: ActivatedRoute, useValue: { fragment } },
        { provide: StudioStore, useValue: { name: () => 'Fig Street Pottery', details: () => undefined } },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true) as never;
    navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true) as never;
    const fixture = TestBed.createComponent(ConfirmEmailPage);
    element = fixture.nativeElement;
    document.body.append(element);
    await settle();
  }

  const heading = () => element.querySelector('h1')?.textContent?.trim();
  const text = () => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (name: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
  async function press(name: string) {
    button(name).click();
    await settle();
  }
  const links = () => [...element.querySelectorAll('a')].map((a) => a.textContent?.trim());

  beforeEach(() => {
    user.set(null);
    auth.refresh.mockClear();
  });
  afterEach(() => {
    backend?.verify();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('opening the link only checks it; the button uses it, once (AC-34.2)', async () => {
    await render();
    expect(navigateByUrl).toHaveBeenCalledWith('/confirm-email', { replaceUrl: true });
    expect(heading()).toBe('Confirm your new email address');
    await state('VALID');
    expect(text()).toContain(
      'The account this link was made for will use the address our email was sent to. The old address stops working for sign-in. Nobody is signed out.',
    );
    backend.expectNone((request) => request.url.endsWith('/email-confirmations'));
    button('Confirm this address').click();
    button('Confirm this address').click();
    await settle();
    const post = await take('/email-confirmations');
    expect(post.request.body).toEqual({ token: TOKEN });
    post.flush({ outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' });
    await settle();
    expect(heading()).toBe('Your new email address is confirmed');
    expect(element.querySelector('h1')).toBe(document.activeElement);
    expect(links()).toEqual(['Sign in']);
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('You’re signed in as');
    expect(TestBed.inject(Title).getTitle()).toBe('Your new email address is confirmed | Fig Street Pottery');
    expect(TestBed.inject(Title).getTitle() + text()).not.toContain(TOKEN);
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
  });

  it.each([
    ['USED', 'This link has already been used', 'The address it was sent to was confirmed. Try signing in with it.'],
    ['SUPERSEDED', 'This link no longer works', 'A newer link or a password change replaced this one.'],
    ['EXPIRED', 'This link has expired', 'To try again, ask for a new link under Email in My account.'],
    ['INVALID', 'We can’t use this link', 'It may be incomplete.'],
  ])('a %s link: says so, with no button', async (value, title, body) => {
    user.set({ id: 'u1', name: 'Ana', email: 'a@x.com', role: 'CUSTOMER', status: 'ACTIVE' });
    await render();
    await state(value);
    expect(heading()).toBe(title);
    expect(text()).toContain(body);
    expect(element.querySelector('button')).toBeNull();
    expect(links()).toEqual(['Go to my account']);
  });

  it('a link of another kind is not one this page can use', async () => {
    await render();
    await state('VALID', 'RESET_PASSWORD');
    expect(heading()).toBe('We can’t use this link');
  });

  it.each(['token=abc', 'other=1'])('a cut-off link (%s) is judged without a request', async (value) => {
    await render(value);
    expect(heading()).toBe('We can’t use this link');
  });

  it('without a link in the address (reload, Back) asks nothing and says nothing against the link', async () => {
    await render(null);
    expect(heading()).toBe('Open the link in your email again');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the link when the address loses it', async () => {
    await render();
    fragment.next(null);
    await state('VALID');
    expect(heading()).toBe('Confirm your new email address');
  });

  it('Try again checks again', async () => {
    await render();
    await answer('/link-checks', 503, null);
    expect(heading()).toBe('We couldn’t check your link');
    await press('Try again');
    await state('VALID');
    expect(button('Confirm this address')).toBeTruthy();
  });

  it.each([
    [409, 'email-in-use', 'This email address is already in use'],
    [422, 'link-expired', 'This link has expired'],
    [422, 'link-used', 'This link has already been used'],
    [422, 'link-superseded', 'This link no longer works'],
    [422, 'link-invalid', 'We can’t use this link'],
  ])('a %i %s at the press', async (status, slug, title) => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await refuse(status, slug);
    expect(heading()).toBe(title);
  });

  it.each([
    [429, 'rate-limited', 'Too many requests.'],
    [503, 'busy', 'The system is busy, so your address hasn’t changed.'],
    [403, 'csrf-token', 'Nothing was changed.'],
    [403, 'forbidden', 'A member of staff is signed in here.'],
  ])('a %i %s leaves the link to be pressed again', async (status, slug, message) => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await refuse(status, slug);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(button('Confirm this address')).toBeTruthy();
  });

  it('staff signed in: no button, and a way to sign out', async () => {
    user.set({ id: 's1', name: 'Mira', email: 'm@x.com', role: 'TEACHER', status: 'ACTIVE' });
    await render();
    await state('VALID');
    expect(text()).toContain('A member of staff is signed in here.');
    expect(button('Confirm this address')).toBeUndefined();
    expect(button('Sign out')).toBeTruthy();
    expect(text()).not.toContain('will use the address');
  });

  it('somebody signed in is told that the link may be another account’s', async () => {
    user.set({ id: 'u2', name: 'Ben Cole', email: 'b@x.com', role: 'CUSTOMER', status: 'ACTIVE' });
    await render();
    await state('VALID');
    expect(text()).toContain('You’re signed in as Ben Cole.');
  });

  it('after a lost answer, a link that is used now was used by that press', async () => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await answer('/email-confirmations', 502, null);
    await state('USED');
    expect(heading()).toBe('Your new email address is confirmed');
  });

  it('after a lost answer with the link unused, claims neither, and a later "used" is the lost press', async () => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await answer('/email-confirmations', 502, null);
    await state('VALID');
    expect(heading()).toBe('We’re not sure your new address was confirmed');
    expect(text()).not.toContain('Nothing was changed');
    await press('Confirm this address');
    await refuse(503, 'busy');
    expect(heading()).toBe('We’re not sure your new address was confirmed');
    await press('Confirm this address');
    await refuse(422, 'link-used');
    expect(heading()).toBe('Your new email address is confirmed');
  });

  it.each([
    ['SUPERSEDED', 'This link no longer works'],
    ['EXPIRED', 'This link has expired'],
  ])('after a lost answer, a link that is %s now confirmed nothing', async (value, title) => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await answer('/email-confirmations', 502, null);
    await state(value);
    expect(heading()).toBe(title);
    expect(text()).not.toContain('is confirmed');
  });

  it('drops the late answer about a link that another one has replaced', async () => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    const late = await take('/email-confirmations');
    fragment.next(`token=${'f'.repeat(43)}`);
    await settle();
    await state('VALID');
    late.flush({ outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' });
    await settle();
    expect(heading()).toBe('Confirm your new email address');
    expect(button('Confirm this address')).toBeTruthy();
  });

  it('keeps the warning about whose account it was after confirming with someone signed in', async () => {
    user.set({ id: 'u2', name: 'Ben Cole', email: 'b@x.com', role: 'CUSTOMER', status: 'ACTIVE' });
    await render();
    await state('VALID');
    await press('Confirm this address');
    await answer('/email-confirmations', 200, { outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' });
    expect(text()).toContain('You’re signed in as Ben Cole.');
    expect(text()).toContain('the account the link was made for, which may be another one');
  });

  it('after a lost answer that can’t be read back, not sure', async () => {
    await render();
    await state('VALID');
    await press('Confirm this address');
    await answer('/email-confirmations', 502, null);
    await answer('/link-checks', 502, null);
    expect(heading()).toBe('We’re not sure your new address was confirmed');
  });

  it('a session found over keeps the page and its link, and sends again without it', async () => {
    await render();
    await answer('/link-checks', 401, { type: 'x/session-ended', title: 'x', status: 401 });
    await state('VALID');
    await press('Confirm this address');
    await refuse(401, 'session-ended');
    await answer('/email-confirmations', 200, { outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' });
    expect(heading()).toBe('Your new email address is confirmed');
    expect(navigate).not.toHaveBeenCalled();
    expect(auth.clear).toHaveBeenCalled();
  });
});
