import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyProfile } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { LostAnswers, PASSWORD_CHANGE } from '../../core/http/lost-answers';
import { StudioStore } from '../../core/studio/studio-store';
import { UnsavedWork } from '../../core/unsaved/unsaved-work';
import { MyAccountPage } from './my-account-page';
import { StaffProfilePage } from './staff-profile-page';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const mira: CurrentUser = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
const olu: CurrentUser = { id: 's2', name: 'Olu Adeyemi', email: 'olu@example.com', role: 'ADMIN', status: 'ACTIVE' };

const NEW = 'ana.ruiz@example.com';
const OLD_PASSWORD = 'terracotta glaze kiln 22';
const NEW_PASSWORD = 'speckled stoneware bowl 23';

const profile = (user: CurrentUser, over: Partial<MyProfile> = {}): MyProfile => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: '555-0100',
  status: 'ACTIVE',
  pendingEmail: null,
  createdAt: '2027-01-01T00:00:00Z',
  version: 1,
  ...over,
});
const problem = (slug: string, status: number, over: object = {}) => ({
  type: `x/${slug}`,
  title: 'x',
  status,
  ...over,
});

let backend: HttpTestingController;
let element: HTMLElement;
let navigate: ReturnType<typeof vi.fn>;

async function settle() {
  for (let round = 0; round < 6; round++) {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }
}
async function take(match: string, method = 'GET'): Promise<TestRequest> {
  let found: TestRequest | undefined;
  await vi.waitFor(() => {
    TestBed.tick();
    found ??= backend.match((request) => request.method === method && request.urlWithParams.includes(match))[0];
    expect(found, `${method} ${match}`).toBeDefined();
  });
  return found as TestRequest;
}
const answer = async (match: string, body: object | null, status = 200, method = 'GET', etag?: string) => {
  const headers: Record<string, string> = etag ? { ETag: etag } : {};
  (await take(match, method)).flush(body, { status, statusText: 'x', headers });
  await settle();
};
const offline = async (match: string, method: string) => {
  (await take(match, method)).error(new ProgressEvent('error'));
  await settle();
};
const whoIs = (user: CurrentUser | null) =>
  user ? answer('/auth/me', user) : answer('/auth/me', problem('unauthenticated', 401), 401);
/** The record read again around a change. */
const record = (user: CurrentUser, over: Partial<MyProfile> = {}, etag = '"1"') =>
  answer('/me/profile', profile(user, over), 200, 'GET', etag);
const sent = (path: string) => backend.match((request) => request.url.endsWith(path) && request.method === 'POST');

async function setUp(user: CurrentUser) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      {
        provide: StudioStore,
        useValue: { name: () => 'Fig Street Pottery', details: () => ({ phone: '(212) 555-0147' }) },
      },
    ],
  });
  client.setConfig({ httpClient: TestBed.inject(HttpClient) });
  backend = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true) as never;
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const signedIn = TestBed.inject(AuthStore).refresh();
  await whoIs(user);
  await signedIn;
}

const text = () => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const input = (id: string) => element.querySelector<HTMLInputElement>(`#${id}`) as HTMLInputElement;
async function type(id: string, value: string) {
  input(id).value = value;
  input(id).dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}
const button = (name: string) =>
  [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
async function press(name: string) {
  button(name).click();
  await settle();
}
const passwords = () => ['current-password', 'new-password', 'confirm-password'].map((id) => input(id).value);
async function typePasswords(current = OLD_PASSWORD, next = NEW_PASSWORD, confirm = next) {
  await type('current-password', current);
  await type('new-password', next);
  await type('confirm-password', confirm);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('My account: email and password (US-34, US-35)', () => {
  async function render(over: Partial<MyProfile> = {}) {
    await setUp(ana);
    const fixture = TestBed.createComponent(MyAccountPage);
    element = fixture.nativeElement;
    document.body.append(element);
    await record(ana, over);
    await answer('/me/booking-items', { content: [], page: { number: 0, size: 100, totalElements: 0, totalPages: 0 } });
    await whoIs(ana);
  }

  it('has the two sections in the order of the spec, with what password managers need', async () => {
    await render();
    expect([...element.querySelectorAll('h2')].map((h) => h.textContent?.trim())).toEqual([
      'Your details',
      'Email',
      'Password',
      'Your data',
      'Close your account',
    ]);
    expect([...element.querySelectorAll('nav a')].map((a) => a.textContent?.trim())).toEqual([
      'Your details',
      'Email',
      'Password',
      'Your data',
      'Close your account',
    ]);
    const user = element.querySelector<HTMLInputElement>('input[autocomplete="username"]')!;
    expect(user.value).toBe('ana@example.com');
    expect(user.closest('form')).toBe(input('new-password').closest('form'));
    expect(['current-password', 'new-password', 'confirm-password'].map((id) => input(id).autocomplete)).toEqual([
      'current-password',
      'new-password',
      'new-password',
    ]);
    expect(input('account-new-email').autocomplete).toBe('email');
  });

  describe('a new email address', () => {
    async function send(address = NEW, before: Partial<MyProfile> = {}) {
      await type('account-new-email', address);
      await press('Send confirmation link');
      await record(ana, before);
      return take('/me/email-change', 'POST');
    }

    it('is sent for the account on the page, said, and shown as waiting (AC-34.1)', async () => {
      await render();
      const post = await send(`  ${NEW} `);
      expect(post.request.headers.get('X-Account-Id')).toBe('u1');
      expect(post.request.body).toEqual({ newEmail: NEW });
      post.flush(null, { status: 202, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana, { pendingEmail: NEW });
      expect(text()).toContain(`We’ve sent a confirmation link to ${NEW}.`);
      expect(text()).toContain('You’ll keep signing in with ana@example.com until you confirm.');
      expect(text()).toContain('try again in an hour');
      expect(text()).toContain(`A confirmation link for ${NEW} hasn’t been used yet.`);
      expect(input('account-new-email').value).toBe('');
    });

    it('keeps what was typed while it was on its way, and asks before that is left', async () => {
      await render();
      const post = await send();
      await type('account-new-email', 'other@example.com');
      post.flush(null, { status: 202, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana, { pendingEmail: NEW });
      expect(input('account-new-email').value).toBe('other@example.com');
      expect(TestBed.inject(UnsavedWork).page?.unsavedChanges()).toBe('the new email address you typed');
    });

    it.each([
      ['', 'Enter your new email address'],
      ['ana@localhost', 'Enter an email address like name@example.com'],
      ['ANA@example.com', 'That’s the address you sign in with now'],
    ])('sends nothing for "%s"', async (address, message) => {
      await render();
      await type('account-new-email', address);
      await press('Send confirmation link');
      expect(text()).toContain(message);
      expect(sent('/me/email-change')).toHaveLength(0);
    });

    it('says an address in use under the field, and keeps what was typed (AC-34.3)', async () => {
      await render();
      (await send()).flush(problem('email-in-use', 409), { status: 409, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana);
      expect(text()).toContain('Error: This email address is already in use');
      expect(input('account-new-email').value).toBe(NEW);
    });

    it('says that it is one’s own address where that was confirmed meanwhile', async () => {
      await render();
      (await send()).flush(problem('email-in-use', 409), { status: 409, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana, { email: NEW });
      expect(text()).toContain('That’s the address you sign in with now');
      expect(text()).not.toContain('already in use');
    });

    it.each([
      [429, 'rate-limited', 'Too many requests, so no link was sent this time.'],
      [503, 'busy', 'The system is busy, so no link was sent.'],
      [403, 'csrf-token', 'We couldn’t send the link. Nothing was changed.'],
    ])('says what a %i refusal did', async (status, slug, message) => {
      await render();
      (await send()).flush(problem(slug, status), { status, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(text()).toContain(message);
      expect(input('account-new-email').value).toBe(NEW);
    });

    it.each([
      ['waits now and didn’t before', null, NEW, true],
      ['waited already', NEW, NEW, false],
      ['doesn’t wait', null, null, false],
    ])('after a lost answer, where the address %s', async (_what, before, after, known) => {
      await render();
      const post = await send(NEW, { pendingEmail: before });
      post.error(new ProgressEvent('error'));
      await settle();
      await record(ana, { pendingEmail: after });
      await whoIs(ana);
      expect(text().includes('We’ve sent a confirmation link')).toBe(known);
      expect(text().includes('We’re not sure the link was sent')).toBe(!known);
      expect(text()).not.toContain('Nothing was changed');
    });

    it('stays not sure when a later try is refused', async () => {
      await render();
      (await send()).error(new ProgressEvent('error'));
      await settle();
      await record(ana);
      await whoIs(ana);
      await press('Send confirmation link');
      await record(ana);
      (await take('/me/email-change', 'POST')).flush(problem('busy', 503), { status: 503, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(text()).toContain('We’re not sure the link was sent');
      expect(text()).not.toContain('no link was sent');
    });

    it('drops the form and what was typed where another account is signed in (ADR-009)', async () => {
      await render();
      (await send()).flush(problem('different-account', 409), { status: 409, statusText: 'x' });
      await settle();
      await whoIs(ben);
      await record(ben);
      await answer('/me/booking-items', {
        content: [],
        page: { number: 0, size: 100, totalElements: 0, totalPages: 0 },
      });
      await whoIs(ben);
      expect(text()).toContain('A different account is signed in');
      expect(text()).toContain('Nothing was changed.');
      expect(input('account-new-email').value).toBe('');
      expect(input('account-new-email').closest('section')?.textContent).toContain('ben@example.com');
    });
  });

  describe('a new password', () => {
    /** Presses, lets the record and the session be read, and hands over the request. */
    async function change(before: Partial<MyProfile> = {}) {
      await typePasswords();
      await press('Change password');
      await record(ana, before);
      await whoIs(ana);
      return take('/auth/password-change', 'POST');
    }
    const changed = async (post: TestRequest, after: Partial<MyProfile> = {}, etag = '"2"') => {
      post.flush(null, { status: 204, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana, after, etag);
    };
    const refuse = async (post: TestRequest, status: number, body: object) => {
      post.flush(body, { status, statusText: 'x' });
      await settle();
      await whoIs(ana);
    };

    it.each([
      ['', NEW_PASSWORD, NEW_PASSWORD, 'Enter your current password'],
      [OLD_PASSWORD, 'short', 'short', 'Use at least 15 characters'],
      [OLD_PASSWORD, 'a'.repeat(65), 'a'.repeat(65), 'Use 64 characters or fewer'],
      [OLD_PASSWORD, NEW_PASSWORD, `${NEW_PASSWORD}x`, 'The passwords don’t match'],
    ])('sends nothing and keeps what was typed (%#)', async (current, next, confirm, message) => {
      await render();
      await typePasswords(current, next, confirm);
      await press('Change password');
      expect(text()).toContain(message);
      expect(passwords()).toEqual([current, next, confirm]);
      backend.expectNone((request) => request.method !== 'GET' || request.url.endsWith('/auth/me'));
    });

    it('changes it, empties the fields and says so (AC-35.1); the next save uses the new version', async () => {
      await render();
      const post = await change();
      expect(post.request.body).toEqual({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
      expect(passwords()).toEqual([OLD_PASSWORD, NEW_PASSWORD, NEW_PASSWORD]);
      await changed(post);
      expect(passwords()).toEqual(['', '', '']);
      expect(text()).toContain('Password changed. Your other sessions were signed out.');
      expect(text()).not.toContain('email change');
      await type('account-phone', '555-0142');
      await press('Save details');
      expect((await take('/me/profile', 'PUT')).request.headers.get('If-Match')).toBe('"2"');
    });

    it.each([
      ['went with it', NEW, { pendingEmail: null }, 'Your email change was cancelled. Ask for it again'],
      ['was confirmed meanwhile', NEW, { email: NEW }, null],
      ['was not there', null, {}, null],
    ])('says about a waiting email change what it knows: it %s (AC-34.5)', async (_what, pending, after, message) => {
      await render({ pendingEmail: pending });
      await changed(await change({ pendingEmail: pending }), after);
      if (message) expect(text()).toContain(message);
      else expect(text()).not.toContain('email change');
    });

    it('says only what would follow where the record could not be read first', async () => {
      await render();
      await typePasswords();
      await press('Change password');
      await offline('/me/profile', 'GET');
      await whoIs(ana);
      await changed(await take('/auth/password-change', 'POST'));
      expect(text()).toContain('If an email change was waiting to be confirmed, it has been cancelled.');
    });

    it.each([
      [422, problem('wrong-password', 422), 'Error: Your current password is incorrect'],
      [
        400,
        problem('validation', 400, { errors: [{ field: 'newPassword', code: 'common-password', message: 'x' }] }),
        'Error: That password is too common. Try a few unrelated words.',
      ],
      [422, problem('sign-in-locked', 422), 'Too many tries. Your password hasn’t been changed.'],
      [422, problem('rate-limited', 422), 'Too many tries. Your password hasn’t been changed.'],
      [503, problem('busy', 503), 'The system is busy, so your password hasn’t been changed.'],
      [403, problem('csrf-token', 403), 'We couldn’t change your password. It hasn’t been changed. Try again.'],
    ])('empties the fields after a %i and says why (%#)', async (status, body, message) => {
      await render();
      await refuse(await change(), status, body);
      expect(passwords()).toEqual(['', '', '']);
      expect(text()).toContain(message);
      // Only what the server said is under a field: nobody is told to fill in what was emptied for them.
      expect(text()).not.toContain('Enter the password again');
    });

    it('sends nothing into another person’s session: who is signed in is asked first', async () => {
      await render();
      await typePasswords();
      await press('Change password');
      await record(ben);
      await whoIs(ben);
      expect(sent('/auth/password-change')).toHaveLength(0);
      await record(ben);
      await answer('/me/booking-items', {
        content: [],
        page: { number: 0, size: 100, totalElements: 0, totalPages: 0 },
      });
      await whoIs(ben);
      expect(text()).toContain('A different account is signed in');
      expect(text()).toContain('Nothing was changed.');
      expect(passwords()).toEqual(['', '', '']);
    });

    it('after a lost answer says it may have changed, and then that the old password may be the wrong one', async () => {
      await render();
      (await change()).error(new ProgressEvent('error'));
      await settle();
      await whoIs(ana);
      expect(passwords()).toEqual(['', '', '']);
      expect(text()).toContain('We’re not sure your password was changed');
      expect(text()).toContain('sign in with the new one');
      expect(text()).not.toContain('hasn’t been changed');
      await refuse(await change(), 422, problem('wrong-password', 422));
      expect(text()).toContain('Your earlier change may have gone through');
    });

    it('stays not sure where the next try is refused for another reason', async () => {
      await render();
      (await change()).flush(null, { status: 502, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await refuse(await change(), 503, problem('busy', 503));
      expect(text()).toContain('We’re not sure your password was changed');
      expect(text()).not.toContain('hasn’t been changed');
    });

    it('after a lost answer with the session gone, goes to the signed-out page with the doubt', async () => {
      await render();
      (await change()).error(new ProgressEvent('error'));
      await settle();
      await whoIs(null);
      expect(TestBed.inject(AuthStore).passwordDoubted()).toBe(true);
      expect(navigate).toHaveBeenCalledWith(['/signed-out'], expect.anything());
      expect(TestBed.inject(LostAnswers).has('u1', PASSWORD_CHANGE)).toBe(true);
    });
  });
});

describe('Staff profile (SCR-16, US-35)', () => {
  async function render() {
    await setUp(mira);
    const fixture = TestBed.createComponent(StaffProfilePage);
    element = fixture.nativeElement;
    document.body.append(element);
    await settle();
  }

  it('says who is signed in and changes the password', async () => {
    await render();
    expect(text()).toContain('Signed in as Mira Chen (Teacher), mira@example.com');
    expect(text()).toContain('To change your name, email or role, ask the studio owner.');
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    await answer('/auth/password-change', null, 204, 'POST');
    await whoIs(mira);
    expect(text()).toContain('Password changed. Your other sessions were signed out.');
    expect(passwords()).toEqual(['', '', '']);
  });

  it('sends nothing where another member of staff is signed in, and drops what was typed', async () => {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(olu);
    expect(sent('/auth/password-change')).toHaveLength(0);
    expect(text()).toContain('You’re now signed in as Olu Adeyemi.');
    expect(text()).toContain('Nothing was changed.');
    expect(passwords()).toEqual(['', '', '']);
  });

  it('says of the person before only what is known', async () => {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    const post = await take('/auth/password-change', 'POST');
    void TestBed.inject(AuthStore).refresh();
    await whoIs(olu);
    expect(text()).toContain('We couldn’t confirm whether the other account’s password was changed.');
    post.flush(null, { status: 204, statusText: 'x' });
    await settle();
    expect(text()).toContain('The other account’s password was changed.');
  });
});
