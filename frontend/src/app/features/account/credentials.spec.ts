import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyProfile } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { csrfInterceptor } from '../../core/http/csrf-interceptor';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { LostAnswers, PASSWORD_CHANGE } from '../../core/http/lost-answers';
import { StudioStore } from '../../core/studio/studio-store';
import { UnsavedWork } from '../../core/unsaved/unsaved-work';
import { RELOAD_PAGE } from '../../shared/util/reload-page';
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
/** A refused token is dropped: the next call of any kind waits for a new one. */
async function newToken() {
  await settle();
  for (const request of backend.match((r) => r.url.endsWith('/auth/csrf'))) {
    document.cookie = 'XSRF-TOKEN=ana-token; Path=/';
    request.flush(null);
  }
  await settle();
}
const whoIs = (user: CurrentUser | null) =>
  user ? answer('/auth/me', user) : answer('/auth/me', problem('unauthenticated', 401), 401);
/** The record read again around a change. */
const record = (user: CurrentUser, over: Partial<MyProfile> = {}, etag = '"1"') =>
  answer('/me/profile', profile(user, over), 200, 'GET', etag);
const sent = (path: string) => backend.match((request) => request.url.endsWith(path) && request.method === 'POST');

async function setUp(user: CurrentUser) {
  document.cookie = 'XSRF-TOKEN=ana-token; Path=/';
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([csrfInterceptor, errorInterceptor])),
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
  document.cookie = 'XSRF-TOKEN=; Path=/; Max-Age=0';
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
      expect(text()).toContain(`We’ve got your request. If an email arrives at ${NEW}, open its link to confirm.`);
      expect(text()).toContain('You’ll keep signing in with ana@example.com until then.');
      expect(text()).toContain('check the address and your spam folder, or try again in an hour');
      expect(text()).toContain('Your address changes as soon as that link is used, by anyone who has the email.');
      expect(text()).toContain('Wrong address? Send a link to the right one');
      expect(text()).toContain('Nothing changes until that link is used.');
      expect(text()).toContain(`A confirmation link for ${NEW} hasn’t been used yet.`);
      expect(input('account-new-email').value).toBe('');
    });

    it('takes only 202 as accepted', async () => {
      await render();
      (await send()).flush(null, { status: 200, statusText: 'x' });
      await settle();
      await record(ana);
      await whoIs(ana);
      expect(text()).toContain('We’re not sure the link was sent');
      expect(text()).not.toContain('We’ve got your request');
    });

    it('says of the account before that a link was asked for it, where another is signed in by the answer', async () => {
      await render();
      (await send()).flush(null, { status: 202, statusText: 'x' });
      await settle();
      await whoIs(ben);
      await record(ben);
      await answer('/me/booking-items', {
        content: [],
        page: { number: 0, size: 100, totalElements: 0, totalPages: 0 },
      });
      await whoIs(ben);
      expect(text()).toContain('A confirmation link was asked for the other account.');
    });

    it('takes nothing from a record of another account', async () => {
      await render();
      (await send()).flush(null, { status: 202, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ben, { pendingEmail: NEW });
      expect(text()).not.toContain('ben@example.com');
      expect(text()).not.toContain('hasn’t been used yet');
    });

    it('reads the record again where the session names another address: confirmed in another tab', async () => {
      await render({ pendingEmail: NEW });
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs({ ...ana, email: NEW });
      await refreshed;
      await record(ana, { email: NEW });
      expect(text()).not.toContain('hasn’t been used yet');
      expect(element.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value).toBe(NEW);
      expect(input('account-new-email').closest('section')?.textContent).toContain(`You sign in with ${NEW}`);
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
      // An email change names its account, so a refused token is replaced and the change sent once more.
      if (slug === 'csrf-token') {
        await newToken();
        (await take('/me/email-change', 'POST')).flush(problem(slug, status), { status, statusText: 'x' });
        await newToken();
      }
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
      expect(text().includes('We’ve got your request')).toBe(known);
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
      await newToken();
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
      expect(text()).not.toContain('Your email change');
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
      else expect(text()).not.toMatch(/Your email change|it has been cancelled/);
    });

    describe('what was said of a link asked for earlier (F1)', () => {
      const request = `If an email arrives at ${NEW}, open its link to confirm.`;
      const waits = `A confirmation link for ${NEW} hasn’t been used yet.`;

      async function ask() {
        await render();
        await type('account-new-email', NEW);
        await press('Send confirmation link');
        await record(ana);
        (await take('/me/email-change', 'POST')).flush(null, { status: 202, statusText: 'x' });
        await settle();
        await whoIs(ana);
        await record(ana, { pendingEmail: NEW });
        expect(text()).toContain(request);
        expect(text()).toContain(waits);
      }

      it.each([
        ['with it', { pendingEmail: null }],
        ['as far as could be told: the record can’t be read afterwards', null],
      ])('goes when the password is changed, %s', async (_how, after) => {
        await ask();
        const post = await change({ pendingEmail: NEW });
        post.flush(null, { status: 204, statusText: 'x' });
        await settle();
        await whoIs(ana);
        if (after) await record(ana, after);
        else await offline('/me/profile', 'GET');
        expect(text()).toContain('Password changed.');
        expect(text()).not.toContain(request);
        expect(text()).not.toContain(waits);
      });

      it.each([
        ['still shows it waiting', { pendingEmail: NEW }, true],
        ['shows none', { pendingEmail: null }, false],
        ['can’t be had', null, false],
      ])('claims neither where the password change is in doubt and the record %s', async (_what, after, shown) => {
        await ask();
        const post = await change({ pendingEmail: NEW });
        post.error(new ProgressEvent('error'));
        await settle();
        await whoIs(ana);
        expect(text()).not.toContain(request);
        if (after) await record(ana, after);
        else await offline('/me/profile', 'GET');
        expect(text().includes(waits)).toBe(shown);
        expect(text()).not.toMatch(/Your email change|it has been cancelled/);
      });

      it('is not said by an answer that comes after the password was changed', async () => {
        await render();
        await type('account-new-email', NEW);
        await press('Send confirmation link');
        await record(ana);
        const email = await take('/me/email-change', 'POST');
        await changed(await change());
        email.flush(null, { status: 202, statusText: 'x' });
        await settle();
        await whoIs(ana);
        await record(ana);
        expect(text()).not.toContain(request);
      });

      it('stays where it was asked for after the password was changed', async () => {
        await render();
        await changed(await change());
        await type('account-new-email', NEW);
        await press('Send confirmation link');
        await record(ana);
        (await take('/me/email-change', 'POST')).flush(null, { status: 202, statusText: 'x' });
        await settle();
        await whoIs(ana);
        await record(ana, { pendingEmail: NEW });
        expect(text()).toContain(request);
      });
    });

    // r6: the record read after the password changed is still out when the next address is asked for.
    describe('a link asked for while the record is still being read after a password change (r6)', () => {
      const request = `If an email arrives at ${NEW}, open its link to confirm.`;
      const waits = `A confirmation link for ${NEW} hasn’t been used yet.`;

      /** Changes the password and gives back the read of the record that follows, unanswered. */
      async function passwordChanged() {
        const post = await change({ pendingEmail: 'old@example.com' });
        post.flush(null, { status: 204, statusText: 'x' });
        await settle();
        await whoIs(ana);
        return take('/me/profile');
      }
      async function ask() {
        await type('account-new-email', NEW);
        await press('Send confirmation link');
        await record(ana);
        return take('/me/email-change', 'POST');
      }
      async function accepted(post: TestRequest) {
        post.flush(null, { status: 202, statusText: 'x' });
        await settle();
        await whoIs(ana);
        return take('/me/profile');
      }
      const read = async (request: TestRequest, pendingEmail: string | null) => {
        request.flush(profile(ana, { pendingEmail }), { headers: { ETag: '"2"' } });
        await settle();
      };
      const fail = async (request: TestRequest) => {
        request.error(new ProgressEvent('error'));
        await settle();
      };

      describe.each(['before the link is accepted', 'between that and its record', 'after its record'])(
        'the old read answered %s',
        (when) => {
          it.each(['as it was before the request', 'not at all'])('keeps what the request says: %s', async (how) => {
            await render({ pendingEmail: 'old@example.com' });
            const old = await passwordChanged();
            const answerOld = () => (how === 'not at all' ? fail(old) : read(old, null));
            const post = await ask();
            if (when === 'before the link is accepted') await answerOld();
            const latest = await accepted(post);
            if (when === 'between that and its record') await answerOld();
            await read(latest, NEW);
            if (when === 'after its record') await answerOld();
            expect(text()).toContain(request);
            expect(text()).toContain(waits);
            expect(text()).toContain('Password changed.');
            expect(text()).not.toContain('old@example.com');
            expect(text()).not.toContain('Your email change was cancelled');
          });
        },
      );

      it('drops an answer that the password overtook once the record shows nothing waiting', async () => {
        await render();
        const email = await ask();
        // The address is accepted after the password has changed, and its record is read before that change's is.
        const post = await change();
        const latest = await accepted(email);
        post.flush(null, { status: 204, statusText: 'x' });
        await settle();
        await whoIs(ana);
        const after = await take('/me/profile');
        await read(latest, NEW);
        expect(text()).toContain(request);
        await read(after, null);
        expect(text()).not.toContain(request);
        expect(text()).not.toContain(waits);
      });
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

    it('sends the token read before asking who is signed in, and once only', async () => {
      await render();
      await typePasswords();
      await press('Change password');
      await record(ana);
      // Somebody else signs in between the question and the change: the token in the browser rotates.
      const me = await take('/auth/me');
      document.cookie = 'XSRF-TOKEN=ben-token; Path=/';
      me.flush(ana);
      await settle();
      const post = await take('/auth/password-change', 'POST');
      expect(post.request.headers.get('X-XSRF-TOKEN')).toBe('ana-token');
      post.flush(problem('csrf-token', 403), { status: 403, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(sent('/auth/password-change')).toHaveLength(0);
      expect(text()).toContain('It hasn’t been changed.');
    });

    it('takes only 204 as changed', async () => {
      await render();
      (await change()).flush(null, { status: 200, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your password was changed');
      expect(text()).not.toContain('Password changed.');
    });

    it('claims nothing where another account is signed in by the time of the answer', async () => {
      await render();
      (await change()).flush(null, { status: 204, statusText: 'x' });
      await settle();
      await whoIs(ben);
      await record(ben);
      await answer('/me/booking-items', {
        content: [],
        page: { number: 0, size: 100, totalElements: 0, totalPages: 0 },
      });
      await whoIs(ben);
      expect(text()).toContain('We couldn’t confirm whether the other account’s password was changed.');
      expect(text()).not.toContain('password was changed. Whatever you now do on this page is for Ana');
    });

    it('warns above the button what a change does, and offers the way on without the old password', async () => {
      await render();
      expect(text()).toContain(
        'Changing it signs you out on your other devices and cancels an email change that is waiting.',
      );
      expect(button('Change password').getAttribute('aria-describedby')).toBe('password-consequence');
      const forgot = () =>
        [...element.querySelectorAll('a')].filter((a) => a.textContent?.trim() === 'Forgot your password?');
      expect(forgot().map((a) => a.getAttribute('href'))).toEqual(['/forgot-password?from=account']);
      await refuse(await change(), 422, problem('wrong-password', 422));
      expect(forgot()).toHaveLength(2);
      await refuse(await change(), 422, problem('rate-limited', 422));
      expect(element.querySelector('app-error-summary a[href="/forgot-password?from=account"]')).not.toBeNull();
    });

    it('after a lost answer says it may have changed, and then that the old password may be the wrong one', async () => {
      await render();
      (await change()).error(new ProgressEvent('error'));
      await settle();
      await whoIs(ana);
      await record(ana);
      expect(passwords()).toEqual(['', '', '']);
      expect(text()).toContain('We’re not sure your password was changed');
      expect(text()).toContain('sign in with the new one');
      expect(text()).toContain('the new one is probably in place');
      expect(text()).not.toContain('hasn’t been changed');
      await refuse(await change(), 422, problem('wrong-password', 422));
      expect(text()).toContain('Your earlier change may have gone through');
    });

    it('stays not sure where the next try is refused for another reason', async () => {
      await render();
      (await change()).flush(null, { status: 502, statusText: 'x' });
      await settle();
      await whoIs(ana);
      await record(ana);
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
  const reload = vi.fn();
  async function render() {
    reload.mockClear();
    TestBed.overrideProvider(RELOAD_PAGE, { useValue: reload });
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

  it('takes the form away and says the doubt where nobody can be named after a lost answer', async () => {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    await offline('/auth/password-change', 'POST');
    await whoIs(olu);
    await offline('/auth/me', 'GET');
    expect(element.querySelector('input')).toBeNull();
    expect(text()).toContain(
      'We couldn’t confirm whether the password of the account that was on this page was changed.',
    );
    expect(text()).toContain('We couldn’t check who is signed in now.');
    // Nobody is named, nothing can be changed, and the way on is to load the page again.
    expect(element.querySelector('.switched-heading')?.textContent?.trim()).toBe('We can’t tell who is signed in');
    expect(text()).not.toContain('A different account is signed in');
    expect(text()).not.toContain('Signed in as');
    expect(text()).not.toContain('Mira Chen');
    expect(text()).not.toContain('ask the studio owner');
    expect(reload).not.toHaveBeenCalled();
    await press('Load the page again');
    expect(reload).toHaveBeenCalledOnce();
  });

  async function nobodyCanBeNamed() {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    await offline('/auth/password-change', 'POST');
    await whoIs(olu);
    await offline('/auth/me', 'GET');
  }

  it('keeps saying that nobody can be told on a page opened anew, until the session is read (r3)', async () => {
    await nobodyCanBeNamed();
    expect(TestBed.inject(AuthStore).identityUnread()).toBe(true);
    element.remove();
    const again = TestBed.createComponent(StaffProfilePage);
    element = again.nativeElement;
    document.body.append(element);
    await settle();
    expect(text()).toContain('We can’t tell who is signed in');
    expect(text()).not.toContain('Mira Chen');
    expect(element.querySelector('input')).toBeNull();
    const read = TestBed.inject(AuthStore).refresh();
    await whoIs(mira);
    await read;
    await settle();
    expect(TestBed.inject(AuthStore).identityUnread()).toBe(false);
    expect(text()).toContain('Signed in as Mira Chen');
    expect(element.querySelector('input')).not.toBeNull();
    expect(text()).not.toContain('We can’t tell who is signed in');
  });

  it('says the same person was found again once a later read succeeds (r3)', async () => {
    await nobodyCanBeNamed();
    const read = TestBed.inject(AuthStore).refresh();
    await whoIs(mira);
    await read;
    await settle();
    expect(text()).toContain('Your account was checked again');
    expect(text()).toContain('We couldn’t confirm whether your password was changed.');
    expect(element.querySelector('input')).not.toBeNull();
  });

  it('follows to the person the server names after a lost answer', async () => {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    await offline('/auth/password-change', 'POST');
    await whoIs(olu);
    await whoIs(olu);
    expect(passwords()).toEqual(['', '', '']);
    expect(text()).toContain('You’re now signed in as Olu Adeyemi.');
    expect(text()).toContain('We couldn’t confirm whether the other account’s password was changed.');
  });

  it('empties the form and says the doubt where the same person turns out to be signed in', async () => {
    await render();
    await typePasswords();
    await press('Change password');
    await whoIs(mira);
    await offline('/auth/password-change', 'POST');
    await whoIs(olu);
    await whoIs(mira);
    expect(passwords()).toEqual(['', '', '']);
    expect(text()).toContain('Your account was checked again');
    expect(text()).toContain('We couldn’t confirm whether your password was changed.');
  });

  it('does not send somebody who signs out here to "You’ve been signed out"', async () => {
    await render();
    const out = TestBed.inject(AuthStore).signOut();
    await answer('/auth/logout', null, 204, 'POST');
    await newToken();
    await out;
    expect(navigate).not.toHaveBeenCalledWith(['/signed-out'], expect.anything());
  });

  it('tells an admin what another admin can do, not to ask the studio owner', async () => {
    await setUp(olu);
    element = TestBed.createComponent(StaffProfilePage).nativeElement;
    document.body.append(element);
    await settle();
    expect(text()).toContain('Another admin can change your role.');
    expect(text()).not.toContain('studio owner');
    expect(text()).toContain('Changing it signs you out on your other devices.');
    expect(text()).not.toContain('email change');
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
    expect(text()).toContain('We couldn’t confirm whether the other account’s password was changed.');
    expect(text()).not.toContain('The other account’s password was changed.');
  });
});
