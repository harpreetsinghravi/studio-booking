import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyProfile, PageMyBookingItem } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ClosureResult } from '../../core/auth/closure-result';
import { ReturnClass } from '../../core/auth/return-class';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { LostAnswers } from '../../core/http/lost-answers';
import { UnsavedWork } from '../../core/unsaved/unsaved-work';
import { URL_KEPT_MS } from '../../shared/util/save-file';
import { MyAccountPage } from './my-account-page';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const profile = (user: CurrentUser, over: Partial<MyProfile> = {}): MyProfile => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: '555-0100',
  status: 'ACTIVE',
  createdAt: '2027-01-01T00:00:00Z',
  version: 1,
  ...over,
});

const ahead = (bookings = 0, places = 0): PageMyBookingItem => ({
  content: [
    ...Array.from({ length: bookings }, () => ({ kind: 'BOOKING', booking: { status: 'CONFIRMED' } })),
    ...Array.from({ length: places }, () => ({ kind: 'WAITLIST_ENTRY', waitlistEntry: { status: 'WAITING' } })),
  ] as PageMyBookingItem['content'],
  page: { number: 0, size: 100, totalElements: bookings + places, totalPages: bookings + places ? 1 : 0 },
});

const exportOf = (user: CurrentUser) => ({
  exportedAt: '2027-01-04T15:00:00Z',
  account: { id: user.id, name: user.name, email: user.email, status: 'ACTIVE', signedUpAt: '2027-01-01T00:00:00Z' },
  bookings: [],
  waitlistEntries: [],
  attendanceMarks: [],
});

describe('MyAccountPage (SCR-09; US-25, US-36, US-37)', () => {
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<MyAccountPage>>;
  let element: HTMLElement;
  let navigate: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;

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
  const problem = (slug: string, status: number) => ({ type: `x/${slug}`, title: 'x', status });
  const whoIs = (user: CurrentUser | null) =>
    user ? answer('/auth/me', user) : answer('/auth/me', problem('unauthenticated', 401), 401);
  /** The profile, what is ahead, and who is signed in. */
  async function loads(user: CurrentUser, over: Partial<MyProfile> = {}, items = ahead()) {
    await answer('/me/profile', profile(user, over), 200, 'GET', '"1"');
    await answer('/me/booking-items', items);
    await whoIs(user);
  }

  async function render(over: Partial<MyProfile> = {}, items = ahead()) {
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
    navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true) as never;
    const signedIn = TestBed.inject(AuthStore).refresh();
    await whoIs(ana);
    await signedIn;
    fixture = TestBed.createComponent(MyAccountPage);
    element = fixture.nativeElement;
    document.body.append(element);
    await loads(ana, over, items);
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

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
  const dialog = () => document.querySelector('mat-dialog-container');
  async function choose(label: string) {
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)?.click();
    await settle();
    await vi.waitFor(() => expect(dialog()).toBeNull());
  }
  /** Types the password, presses, and lets the page read again what is ahead. */
  async function askToClose(items = ahead(), password = 'terracotta glaze kiln 22') {
    await type('close-password', password);
    await press('Close my account…');
    await answer('/me/booking-items', items);
    await whoIs(ana);
  }
  async function confirmClose() {
    await askToClose();
    await choose('Close account');
  }
  const closures = () => backend.match((request) => request.url.endsWith('/me/closure'));

  it('shows the account’s own details and says what closing does with what is ahead', async () => {
    await render({}, ahead(2, 1));
    expect(input('account-name').value).toBe('Ana Ruiz');
    expect(input('account-phone').value).toBe('555-0100');
    expect(text()).toContain('You sign in with ana@example.com.');
    expect(text()).toContain('Your 2 bookings for classes that haven’t started are cancelled, even inside 24 hours.');
    expect(text()).toContain('You are taken off the waitlist you’re on.');
    expect(text()).not.toContain('New email');
  });

  it('shows no form and a retry when the account can’t be read, also for a success that isn’t one', async () => {
    await render();
    fixture.destroy();
    fixture = TestBed.createComponent(MyAccountPage);
    element = fixture.nativeElement;
    document.body.append(element);
    await answer('/me/profile', {}, 200, 'GET', '"1"');
    expect(text()).toContain('We couldn’t load your account');
    expect(element.querySelector('form')).toBeNull();
    await press('Try again');
    await loads(ana);
    expect(input('account-name').value).toBe('Ana Ruiz');
  });

  describe('details', () => {
    it('sends what was typed for the account and version that were loaded (AC-25.1)', async () => {
      await render();
      await type('account-phone', ' 555-0142 ');
      await press('Save details');
      const put = await take('/me/profile', 'PUT');
      expect(put.request.headers.get('X-Account-Id')).toBe('u1');
      expect(put.request.headers.get('If-Match')).toBe('"1"');
      expect(put.request.body).toEqual({ name: 'Ana Ruiz', phone: '555-0142' });
      put.flush(profile(ana, { phone: '555-0142' }), { headers: { ETag: '"2"' } });
      await settle();
      await whoIs(ana);
      await whoIs(ana);
      expect(text()).toContain('Details saved.');
      expect(input('account-phone').value).toBe('555-0142');
      expect(TestBed.inject(UnsavedWork).page?.unsavedChanges()).toBeNull();
    });

    it('sends nothing for an empty name (AC-25.2), a bad phone, or a name over 100 characters', async () => {
      await render();
      await type('account-name', ' ');
      await type('account-phone', 'abc');
      await press('Save details');
      expect(text()).toContain('Error: Enter your name');
      expect(text()).toContain('Error: Enter a phone number, for example 555-0142');
      await type('account-name', 'a'.repeat(101));
      expect(text()).toContain('Error: Use 100 characters or fewer');
      expect(backend.match((request) => request.method === 'PUT')).toHaveLength(0);
    });

    it('asks before entries are lost', async () => {
      await render();
      expect(TestBed.inject(UnsavedWork).page?.unsavedChanges()).toBeNull();
      await type('account-name', 'Ana R');
      expect(TestBed.inject(UnsavedWork).page?.unsavedChanges()).toBe('your changes to your details');
    });

    it('409: Ana’s form and entries go, says whom the next press is for, and it holds only Ben’s data', async () => {
      await render();
      await type('account-name', 'Ana Typed');
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await whoIs(ben);
      await loads(ben, { phone: null });
      expect(text()).toContain('A different account is signed in');
      expect(text()).toContain('You’re now signed in as Ben Cole.');
      expect(text()).toContain('Nothing was changed.');
      expect(text()).toContain('Whatever you now save, download or close on this page is for Ben Cole’s account.');
      expect(text()).not.toContain('Ana');
      expect(input('account-name').value).toBe('Ben Cole');
      expect(document.activeElement?.getAttribute('role')).toBe('alert');
      await press('Save details');
      const put = await take('/me/profile', 'PUT');
      expect(put.request.headers.get('X-Account-Id')).toBe('u2');
      expect(put.request.body).toEqual({ name: 'Ben Cole', phone: null });
    });

    it('409 with the same person back: loads again and says to try again', async () => {
      await render();
      await type('account-name', 'Ana Typed');
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await whoIs(ana);
      await loads(ana);
      expect(text()).toContain('Nothing was changed. Try again.');
      expect(text()).not.toContain('A different account is signed in');
      expect(input('account-name').value).toBe('Ana Ruiz');
    });

    it('409 and no answer to who is signed in: the load error and no form', async () => {
      await render();
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await answer('/auth/me', null, 500);
      expect(text()).toContain('We couldn’t load your account');
      expect(element.querySelector('form')).toBeNull();
    });

    it('412: shows both, keeps what was typed and takes what wasn’t', async () => {
      await render();
      await type('account-name', 'Ana Typed');
      await press('Save details');
      await answer('/me/profile', problem('stale-version', 412), 412, 'PUT');
      await answer('/me/profile', profile(ana, { name: 'Ana Elsewhere', phone: '555-9999' }), 200, 'GET', '"3"');
      await whoIs(ana);
      await whoIs(ana).catch(() => undefined);
      expect(text()).toContain('Your details were changed somewhere else');
      expect(text()).toContain('Ana Elsewhere');
      expect(input('account-name').value).toBe('Ana Typed');
      expect(input('account-phone').value).toBe('555-9999');
      expect(document.activeElement?.tagName).toBe('APP-OUTCOME');
      await press('Save details');
      expect((await take('/me/profile', 'PUT')).request.headers.get('If-Match')).toBe('"3"');
    });

    it('412: a field that wasn’t touched takes the newer value', async () => {
      await render();
      await type('account-phone', '555-0142');
      await press('Save details');
      await answer('/me/profile', problem('stale-version', 412), 412, 'PUT');
      await answer('/me/profile', profile(ana, { name: 'Ana Elsewhere' }), 200, 'GET', '"3"');
      await whoIs(ana);
      expect(input('account-name').value).toBe('Ana Elsewhere');
      expect(input('account-phone').value).toBe('555-0142');
    });

    it.each([
      ['no answer', 0],
      ['a server error', 500],
    ])('%s: saved only where the read shows a new version with what was sent', async (_name, status) => {
      await render();
      await type('account-name', 'Ana New');
      await press('Save details');
      const put = await take('/me/profile', 'PUT');
      if (status === 0) put.error(new ProgressEvent('error'));
      else put.flush(null, { status, statusText: 'x' });
      await settle();
      await answer('/me/profile', profile(ana, { name: 'Ana New' }), 200, 'GET', '"2"');
      await whoIs(ana);
      await whoIs(ana);
      expect(text()).toContain('Details saved. No answer came back at first, so we checked.');
      expect(TestBed.inject(Notifier)).toBeDefined();
    });

    it('an unreadable success that can’t be read back claims nothing, and a later busy refusal doesn’t either', async () => {
      await render();
      await type('account-name', 'Ana New');
      await press('Save details');
      await answer('/me/profile', {}, 200, 'PUT');
      await answer('/me/profile', null, 500);
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your details were saved');
      expect(text()).not.toContain('Nothing was changed');
      await press('Save details');
      await answer('/me/profile', problem('busy', 503), 503, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your details were saved');
      expect(text()).not.toContain('weren’t saved');
    });

    it('a matching record that may have been there before is not claimed as saved', async () => {
      await render();
      await press('Save details');
      await answer('/me/profile', null, 500, 'PUT');
      await answer('/me/profile', profile(ana), 200, 'GET', '"1"');
      await whoIs(ana);
      await whoIs(ana);
      expect(text()).toContain('Your saved details are already as you typed them.');
      expect(text()).not.toContain('Details saved.');
    });

    it('503 busy: says so and nothing was saved', async () => {
      await render();
      await press('Save details');
      await answer('/me/profile', problem('busy', 503), 503, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('The system is busy, so your details weren’t saved.');
    });
  });

  describe('download', () => {
    let saved: { name: string; content: Blob }[];
    let revoked: string[];
    beforeEach(() => {
      saved = [];
      revoked = [];
      let content: Blob;
      URL.createObjectURL = vi.fn((blob: Blob) => ((content = blob), 'blob:x'));
      URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        saved.push({ name: this.download, content });
      });
    });

    async function download(body: object | null, status = 200) {
      await press('Download my data');
      (await take('/me/data-export')).flush(body, {
        status,
        statusText: 'x',
        headers: { 'Content-Disposition': 'attachment; filename="studio-booking-my-data-2027-01-04.json"' },
      });
      await settle();
    }

    it('hands over the server’s file under its name and keeps no address to it (AC-36.1)', async () => {
      await render();
      await download(exportOf(ana));
      await whoIs(ana);
      expect(saved.map((file) => file.name)).toEqual(['studio-booking-my-data-2027-01-04.json']);
      expect(JSON.parse(await saved[0].content.text())).toEqual(exportOf(ana));
      expect(text()).toContain('studio-booking-my-data-2027-01-04.json (JSON, about 1 KB)');
      expect(document.querySelector('a[download]')).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, URL_KEPT_MS + 50));
      expect(revoked).toEqual(['blob:x']);
    });

    it('saves nothing of another account and shows whose page it is now', async () => {
      await render();
      await download(exportOf(ben));
      await whoIs(ben);
      await whoIs(ben).catch(() => undefined);
      await loads(ben);
      expect(saved).toEqual([]);
      expect(text()).toContain('A different account is signed in');
      expect(text()).toContain('Nothing was downloaded.');
    });

    it('saves no file of another account while the session still names this one', async () => {
      await render();
      await download(exportOf(ben));
      await whoIs(ana);
      await whoIs(ana);
      await loads(ana);
      expect(saved).toEqual([]);
      expect(text()).toContain('Nothing was downloaded. Try again.');
    });

    it('saves nothing when another account signed in while the file was made', async () => {
      await render();
      await download(exportOf(ana));
      await whoIs(ben);
      await loads(ben);
      expect(saved).toEqual([]);
      expect(text()).toContain('Nothing was downloaded.');
    });

    it.each([
      ['a lost connection', 0, 'We couldn’t reach the server, so nothing was downloaded.'],
      ['a server error', 500, 'We couldn’t prepare your file, so nothing was downloaded.'],
      ['a success without a file', 200, 'We couldn’t prepare your file, so nothing was downloaded.'],
    ])('%s is said', async (_name, status, message) => {
      await render();
      await press('Download my data');
      const request = await take('/me/data-export');
      if (status === 0) request.error(new ProgressEvent('error'));
      else request.flush(status === 200 ? {} : null, { status, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(saved).toEqual([]);
      expect(text()).toContain(message);
      expect(button('Download my data').getAttribute('aria-disabled')).not.toBe('true');
    });
  });

  describe('closing', () => {
    it('asks once, with the safe answer first, and sends nothing when the account is kept', async () => {
      await render();
      await askToClose();
      expect(dialog()?.textContent).toContain('Close Ana Ruiz’s account?');
      expect([...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim())).toEqual([
        'Keep my account',
        'Close account',
      ]);
      button('Close my account…').click();
      await settle();
      expect(document.querySelectorAll('mat-dialog-container')).toHaveLength(1);
      await choose('Keep my account');
      expect(closures()).toHaveLength(0);
    });

    it('asks nothing without a password', async () => {
      await render();
      await press('Close my account…');
      expect(text()).toContain('Enter your password');
      expect(dialog()).toBeNull();
    });

    it('shows changed bookings before it asks', async () => {
      await render();
      await askToClose(ahead(1, 0));
      expect(dialog()).toBeNull();
      expect(text()).toContain('This has changed');
      expect(text()).toContain('You now have 1 booking and no waitlist places. Closing gives them up.');
      expect(input('close-password').value).toBe('');
      expect(text()).toContain('Your booking for a class that hasn’t started is cancelled');
    });

    it('closes: sends the password for the loaded account once, forgets the person and leaves (AC-37.1)', async () => {
      await render();
      const forget = vi.spyOn(TestBed.inject(ReturnClass), 'forget');
      await confirmClose();
      button('Closing…').click();
      await settle();
      const sent = closures();
      expect(sent).toHaveLength(1);
      expect(sent[0].request.headers.get('X-Account-Id')).toBe('u1');
      expect(sent[0].request.body).toEqual({ password: 'terracotta glaze kiln 22' });
      sent[0].flush(null, { status: 204, statusText: 'x' });
      await settle();
      // Nothing of the person is on screen from here on, before anything else is asked.
      expect(element.querySelector('input')).toBeNull();
      await whoIs(null);
      expect(navigateByUrl).toHaveBeenCalledWith('/account-closed', { replaceUrl: true, scroll: 'manual' });
      expect(TestBed.inject(ClosureResult).outcome()).toBe('closed');
      expect(TestBed.inject(AuthStore).user()).toBeNull();
      expect(forget).toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it.each([
      ['a wrong password (AC-37.4)', 'wrong-password', 'Your password is incorrect. Your account is still open.'],
      ['the sign-in lock', 'sign-in-locked', 'Too many tries. Your account is still open. Try again'],
      ['the address limit', 'rate-limited', 'Too many tries. Your account is still open. Try again'],
      ['a busy database', 'busy', 'The system is busy, so your account is still open.'],
    ])('%s', async (_name, slug, message) => {
      await render();
      await confirmClose();
      await answer('/me/closure', problem(slug, slug === 'busy' ? 503 : 422), slug === 'busy' ? 503 : 422, 'POST');
      await whoIs(ana);
      expect(text()).toContain(message);
      expect(navigateByUrl).not.toHaveBeenCalled();
      expect(TestBed.inject(AuthStore).user()).not.toBeNull();
    });

    async function lose() {
      await confirmClose();
      (await take('/me/closure', 'POST')).error(new ProgressEvent('error'));
      await settle();
    }

    it('lost answer, session gone: claims neither closed nor open', async () => {
      await render();
      await lose();
      await whoIs(null);
      expect(TestBed.inject(ClosureResult).outcome()).toBe('unsure');
      expect(navigateByUrl).toHaveBeenCalledWith('/account-closed', { replaceUrl: true, scroll: 'manual' });
    });

    it('lost answer, still signed in: not sure, and a later busy answer doesn’t say it is open', async () => {
      await render();
      await lose();
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your account was closed');
      expect(text()).toContain('it may still be open');
      await confirmClose();
      await answer('/me/closure', problem('busy', 503), 503, 'POST');
      await whoIs(ana);
      expect(text()).not.toContain('so your account is still open');
      expect(text()).toContain('We’re not sure your account was closed');
    });

    it('lost answer, then 401 on the next try: not sure, not the plain signed-out page', async () => {
      await render();
      await lose();
      await whoIs(ana);
      await confirmClose();
      await answer('/me/closure', problem('session-ended', 401), 401, 'POST');
      expect(TestBed.inject(ClosureResult).outcome()).toBe('unsure');
      expect(navigate).not.toHaveBeenCalled();
    });

    // QA Q1: with a closure in doubt, whichever request finds the session gone, a sign-in might not work.
    const gone = () => problem('session-ended', 401);
    const findings: [string, () => Promise<void>][] = [
      [
        'the count before the question',
        async () => {
          await type('close-password', 'terracotta glaze kiln 22');
          await press('Close my account…');
          await answer('/me/booking-items', gone(), 401);
          for (const request of backend.match((each) => each.url.endsWith('/auth/me'))) {
            request.flush(gone(), { status: 401, statusText: 'x' });
          }
          await settle();
        },
      ],
      [
        'a download',
        async () => {
          await press('Download my data');
          await answer('/me/data-export', gone(), 401);
        },
      ],
      [
        'a save',
        async () => {
          await type('account-name', 'Ana R');
          await press('Save details');
          await answer('/me/profile', gone(), 401, 'PUT');
        },
      ],
      [
        'a re-read of who is signed in (tab return)',
        async () => {
          const refreshed = TestBed.inject(AuthStore).refresh();
          await whoIs(null);
          await refreshed;
          await settle();
        },
      ],
    ];

    it.each(findings)('not sure it closed, then %s finds the session gone: not sure', async (_name, find) => {
      await render();
      await lose();
      await whoIs(ana);
      await find();
      expect(TestBed.inject(ClosureResult).outcome()).toBe('unsure');
      expect(navigateByUrl).toHaveBeenCalledWith('/account-closed', { replaceUrl: true, scroll: 'manual' });
      expect(navigate).not.toHaveBeenCalled();
      expect(TestBed.inject(AuthStore).user()).toBeNull();
    });

    it.each(findings)('no closure in doubt, %s finds the session gone: signed out as before', async (_name, find) => {
      await render();
      await find();
      expect(TestBed.inject(ClosureResult).outcome()).toBeNull();
      expect(navigateByUrl).not.toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith(['/signed-out'], expect.anything());
    });

    it('not sure it closed, the profile read again on a page opened anew answers 401: not sure', async () => {
      await render();
      await lose();
      await whoIs(ana);
      fixture.destroy();
      fixture = TestBed.createComponent(MyAccountPage);
      element = fixture.nativeElement;
      document.body.append(element);
      await answer('/me/profile', gone(), 401);
      expect(TestBed.inject(ClosureResult).outcome()).toBe('unsure');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('401 without a lost answer before: the signed-out page', async () => {
      await render();
      await confirmClose();
      await answer('/me/closure', problem('session-ended', 401), 401, 'POST');
      expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/my/account' } });
      expect(TestBed.inject(ClosureResult).outcome()).toBeNull();
    });

    it('409: the page and the typed password go, and nothing was changed', async () => {
      await render();
      await confirmClose();
      await answer('/me/closure', problem('different-account', 409), 409, 'POST');
      await whoIs(ben);
      await loads(ben);
      expect(text()).toContain('A different account is signed in');
      expect(text()).toContain('Nothing was changed.');
      expect(input('close-password').value).toBe('');
      expect(navigateByUrl).not.toHaveBeenCalled();
    });

    it('closes the open question when another account signs in', async () => {
      await render();
      await askToClose();
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs(ben);
      await refreshed;
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await loads(ben);
      expect(closures()).toHaveLength(0);
      expect(text()).toContain('You’re now signed in as Ben Cole.');
    });
  });

  // Round 1: whose page is this, and what do we know (M1 to M3, m1 to m7, D1, D3, D7, and the rules of m9).
  describe('what the page knows', () => {
    const ok = { status: 204, statusText: 'x' };
    const offline = () => new ProgressEvent('error');

    async function sendClosure() {
      await confirmClose();
      return take('/me/closure', 'POST');
    }
    async function loseClosure() {
      (await sendClosure()).error(offline());
      await settle();
    }
    /** A save whose answer is lost, read back as `saved` with `etag`. */
    async function loseSave(saved: Partial<MyProfile>, etag: string) {
      await press('Save details');
      (await take('/me/profile', 'PUT')).error(offline());
      await settle();
      await answer('/me/profile', profile(ana, saved), 200, 'GET', etag);
      await whoIs(ana);
    }
    const box = () => element.querySelector('[role="alert"].switched')?.textContent?.replace(/\s+/g, ' ') ?? '';

    it('shows the result in place where the closed page can’t be opened', async () => {
      await render();
      navigateByUrl.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
      (await sendClosure()).flush(null, ok);
      await settle();
      await whoIs(null);
      expect(text()).toContain('Your account is closed');
      expect(text()).not.toMatch(/Ana|555-0100|ana@example/);
      expect(element.querySelector('input')).toBeNull();
      expect(document.activeElement?.tagName).toBe('H1');
      expect(TestBed.inject(ClosureResult).outcome()).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it.each([200, 202])('a %i to a closure is not “closed”', async (status) => {
      await render();
      (await sendClosure()).flush({}, { status, statusText: 'x' });
      await settle();
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your account was closed');
      expect(navigateByUrl).not.toHaveBeenCalled();
    });

    it('another person signed in while the closure was pending: they stay, and it is the other account’s', async () => {
      await render();
      const sent = await sendClosure();
      sent.flush(null, ok);
      await settle();
      await whoIs(ben);
      await whoIs(ben);
      await loads(ben);
      expect(box()).toContain('The other account was closed.');
      expect(box()).not.toContain('Nothing was changed');
      expect(TestBed.inject(AuthStore).user()?.id).toBe('u2');
      expect(TestBed.inject(ClosureResult).outcome()).toBeNull();
      expect(navigateByUrl).not.toHaveBeenCalled();
    });

    it('the page is Ben’s already when Ana’s closure is answered: his stays, and hers is said closed', async () => {
      await render();
      const sent = await sendClosure();
      await press('Download my data');
      await answer('/me/data-export', exportOf(ana));
      await whoIs(ben);
      await loads(ben);
      sent.flush(null, ok);
      await settle();
      await whoIs(ben);
      await whoIs(ben);
      expect(input('account-name').value).toBe('Ben Cole');
      expect(text()).not.toContain('Loading your account');
      expect(box()).toContain('The other account was closed.');
    });

    it.each([
      ['sign-in-locked', { retryAt: '2027-01-04T15:15:00Z' }, 'There have been too many tries. Try again after'],
      ['rate-limited', {}, 'There have been too many tries. Try again'],
    ])('not sure, then %s: still not sure, with the wait', async (slug, extra, said) => {
      await render();
      await loseClosure();
      await whoIs(ana);
      await confirmClose();
      await answer('/me/closure', { ...problem(slug, 422), ...extra }, 422, 'POST');
      await whoIs(ana);
      expect(text()).toContain('We’re not sure your account was closed');
      expect(text()).toContain(said);
      expect(text()).not.toContain('Try again in a moment');
    });

    it('409, nobody can be named, Try again finds Ben: the box says so before anything is typed', async () => {
      await render();
      await type('account-phone', '555-0142');
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await answer('/auth/me', null, 500);
      expect(text()).toContain('We couldn’t load your account');
      await press('Try again');
      await whoIs(ben);
      await loads(ben);
      expect(box()).toContain('A different account is signed in');
      expect(box()).toContain('Nothing was changed.');
      expect(document.activeElement?.classList).toContain('switched');
    });

    it('409, nobody can be named, Try again finds the same person: checked again', async () => {
      await render();
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await answer('/auth/me', null, 500);
      await press('Try again');
      await whoIs(ana);
      await loads(ana);
      expect(box()).toContain('Your account was checked again');
    });

    it('a lost closure, another account, nobody named: the load error claims nothing', async () => {
      await render();
      await loseClosure();
      await whoIs(ben);
      await answer('/auth/me', null, 500);
      expect(text()).toContain('We couldn’t confirm whether the account that was on this page was closed. Try again.');
      expect(text()).not.toContain('Nothing was changed');
    });

    it('the load error of a page opened again after a lost closure claims nothing', async () => {
      await render();
      TestBed.inject(LostAnswers).set('u1', 'account closure', true);
      fixture.destroy();
      fixture = TestBed.createComponent(MyAccountPage);
      element = fixture.nativeElement;
      document.body.append(element);
      await answer('/me/profile', null, 500);
      expect(text()).toContain('We couldn’t confirm whether your account was closed. Try again.');
      expect(text()).not.toContain('Nothing was changed');
    });

    it('not sure it closed, then Ben is found at the next press', async () => {
      await render();
      await loseClosure();
      await whoIs(ana);
      await type('close-password', 'terracotta glaze kiln 22');
      await press('Close my account…');
      await answer('/me/booking-items', ahead());
      await whoIs(ben);
      await loads(ben);
      expect(dialog()).toBeNull();
      expect(box()).toContain('We couldn’t confirm whether the other account was closed.');
      expect(box()).not.toContain('Nothing was changed');
    });

    it('a save in doubt, then 409', async () => {
      await render();
      await type('account-name', 'Ana New');
      await loseSave({}, '"1"');
      await press('Save details');
      await answer('/me/profile', problem('different-account', 409), 409, 'PUT');
      await whoIs(ben);
      await loads(ben);
      expect(box()).toContain('We couldn’t confirm whether the other account’s details were saved.');
      expect(box()).not.toContain('Nothing was changed');
    });

    it('a closure in doubt, then 409 with the same person: no “Nothing was changed”', async () => {
      await render();
      await loseClosure();
      await whoIs(ana);
      await confirmClose();
      await answer('/me/closure', problem('different-account', 409), 409, 'POST');
      await whoIs(ana);
      await loads(ana);
      expect(box()).toContain('We couldn’t confirm whether your account was closed.');
      expect(box()).not.toContain('Nothing was changed');
    });

    it('a save still on its way when the account changes, then answered: said as the other account’s', async () => {
      await render();
      await press('Save details');
      const put = await take('/me/profile', 'PUT');
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs(ben);
      await refreshed;
      await loads(ben);
      expect(box()).toContain('We couldn’t confirm whether the other account’s details were saved.');
      put.flush(profile(ana), { headers: { ETag: '"1"' } });
      await settle();
      expect(box()).toContain('The other account’s details were saved.');
    });

    it('a save that lands clears the doubt: the next refusal says nothing was changed', async () => {
      await render();
      await type('account-name', 'Ana New');
      await loseSave({}, '"1"');
      await press('Save details');
      await answer('/me/profile', profile(ana, { name: 'Ana New' }), 200, 'PUT', '"2"');
      await whoIs(ana);
      await whoIs(ana);
      await press('Save details');
      await answer('/me/profile', problem('busy', 503), 503, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('The system is busy, so your details weren’t saved.');
    });

    it('a save ends a doubt left from an earlier visit of the page', async () => {
      await render();
      TestBed.inject(LostAnswers).set('u1', 'account profile', true);
      await press('Save details');
      await answer('/me/profile', profile(ana), 200, 'PUT', '"1"');
      await whoIs(ana);
      await whoIs(ana);
      await press('Save details');
      await answer('/me/profile', problem('busy', 503), 503, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('so your details weren’t saved');
    });

    it('the person’s own lost save is not “somewhere else”, and what they put back stays', async () => {
      await render();
      await type('account-phone', '555-0199');
      await loseSave({}, '"1"');
      await type('account-phone', '555-0100');
      await press('Save details');
      await answer('/me/profile', problem('stale-version', 412), 412, 'PUT');
      await answer('/me/profile', profile(ana, { phone: '555-0199' }), 200, 'GET', '"2"');
      await whoIs(ana);
      expect(text()).toContain('Your earlier save went through');
      expect(text()).not.toContain('somewhere else');
      expect(input('account-phone').value).toBe('555-0100');
      // The version moved, so nothing is in doubt any more.
      await press('Save details');
      await answer('/me/profile', problem('busy', 503), 503, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('so your details weren’t saved');
    });

    it('412 says that the changes weren’t saved; after a lost answer it doesn’t know', async () => {
      await render();
      await type('account-name', 'Ana Typed');
      await press('Save details');
      await answer('/me/profile', problem('stale-version', 412), 412, 'PUT');
      await answer('/me/profile', profile(ana, { name: 'Ana Elsewhere' }), 200, 'GET', '"3"');
      await whoIs(ana);
      expect(text()).toContain('Your changes weren’t saved. The details we have now:');
      await loseSave({ name: 'Ana Third' }, '"4"');
      expect(text()).toContain('We couldn’t confirm whether your changes were saved.');
      expect(text()).not.toContain('Your changes weren’t saved.');
    });

    it('in doubt, what the server says about a field is shown', async () => {
      await render();
      await type('account-name', 'Ana New');
      await loseSave({}, '"1"');
      expect(text()).toContain('Check your connection, then press Save details again.');
      expect(text()).not.toContain('check first');
      await press('Save details');
      const errors = [{ field: 'phone', code: 'phone', message: 'Enter a phone number like 555-0142' }];
      await answer('/me/profile', { ...problem('validation', 400), errors }, 400, 'PUT');
      await whoIs(ana);
      expect(text()).toContain('Enter a phone number like 555-0142');
      expect(text()).not.toContain('not sure');
    });

    it('a name that comes back composed is the name that was sent', async () => {
      await render();
      const typed = 'Ana Rui\u0301z';
      await type('account-name', typed);
      await press('Save details');
      (await take('/me/profile', 'PUT')).error(offline());
      await settle();
      await answer('/me/profile', profile(ana, { name: typed.normalize('NFC') }), 200, 'GET', '"2"');
      await whoIs(ana);
      await whoIs(ana);
      expect(text()).toContain('Details saved.');
      expect(text()).not.toContain('somewhere else');
    });

    it('keeps what was typed while the save was on its way', async () => {
      await render();
      await type('account-phone', '555-0142');
      await press('Save details');
      const put = await take('/me/profile', 'PUT');
      await type('account-name', 'Ana Typed Meanwhile');
      input('account-name').focus();
      put.flush(profile(ana, { phone: '555-0142' }), { headers: { ETag: '"2"' } });
      await settle();
      await whoIs(ana);
      await whoIs({ ...ana, name: 'Ana From The Server' });
      expect(input('account-name').value).toBe('Ana Typed Meanwhile');
      expect(document.activeElement).toBe(input('account-name'));
      expect(TestBed.inject(UnsavedWork).page?.unsavedChanges()).toBe('your changes to your details');
      // Who is signed in was asked again after the save: the header names the person as the server does now.
      expect(TestBed.inject(AuthStore).user()?.name).toBe('Ana From The Server');
    });

    it('a staff session from another window: the refused page, not a load error to try again', async () => {
      await render();
      fixture.destroy();
      fixture = TestBed.createComponent(MyAccountPage);
      element = fixture.nativeElement;
      document.body.append(element);
      await answer('/me/profile', problem('forbidden', 403), 403);
      await whoIs({ ...ben, role: 'TEACHER' });
      expect(navigateByUrl).toHaveBeenCalledWith('/office/forbidden', { skipLocationChange: true });
      expect(text()).not.toContain('We couldn’t load your account');
    });

    it.each([
      ['staff', { ...ben, role: 'TEACHER' } as CurrentUser],
      ['nobody', null],
    ])('%s: nothing of the customer stays on screen', async (_who, user) => {
      await render();
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs(user);
      await refreshed;
      await settle();
      expect(element.querySelector('input')).toBeNull();
      expect(text()).not.toContain('ana@example.com');
    });

    it('loading another account: nothing of the last one is on screen meanwhile', async () => {
      await render();
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs(ben);
      await refreshed;
      await settle();
      expect(element.querySelector('input')).toBeNull();
      expect(text()).not.toContain('ana@example.com');
    });

    it('a profile of somebody else is never shown, at the load or read back', async () => {
      await render();
      await type('account-name', 'Ana Typed');
      await press('Save details');
      (await take('/me/profile', 'PUT')).error(offline());
      await settle();
      await answer('/me/profile', profile(ben), 200, 'GET', '"2"');
      await whoIs(ana);
      expect(text()).not.toContain('ben@example.com');
      expect(input('account-name').value).toBe('Ana Typed');
      expect(text()).toContain('We’re not sure your details were saved');
      fixture.destroy();
      fixture = TestBed.createComponent(MyAccountPage);
      element = fixture.nativeElement;
      document.body.append(element);
      await loads(ana);
      fixture.destroy();
      fixture = TestBed.createComponent(MyAccountPage);
      element = fixture.nativeElement;
      document.body.append(element);
      await answer('/me/profile', profile(ben), 200, 'GET', '"1"');
      await answer('/me/booking-items', ahead());
      await whoIs(ana);
      expect(element.querySelector('input')).toBeNull();
      expect(text()).not.toContain('ben@example.com');
    });

    it('a count that comes late for the person before changes nothing', async () => {
      await render();
      await type('close-password', 'terracotta glaze kiln 22');
      await press('Close my account…');
      const late = await take('/me/booking-items');
      const refreshed = TestBed.inject(AuthStore).refresh();
      await whoIs(ben);
      await refreshed;
      await loads(ben);
      late.flush(ahead(5, 0));
      await settle();
      expect(dialog()).toBeNull();
      expect(text()).not.toContain('5 bookings');
    });

    it('nothing booked: one line and no cancellations', async () => {
      await render();
      expect(text()).toContain('You have no bookings or waitlist places to lose.');
      expect(text()).not.toContain('those cancellations');
      await askToClose();
      expect(dialog()?.textContent).not.toContain('waitlists');
      await choose('Keep my account');
    });

    it('Keep my account empties and hides the password, without an error', async () => {
      await render();
      await type('close-password', 'terracotta glaze kiln 22');
      element.querySelector<HTMLButtonElement>('[aria-label="Show password"]')?.click();
      await settle();
      await askToClose();
      await choose('Keep my account');
      expect(input('close-password').value).toBe('');
      expect(input('close-password').type).toBe('password');
      expect(text()).not.toContain('Enter your password Error');
      expect(text()).not.toContain('Error:');
    });

    it.each([
      ['wrong-password', 422],
      ['sign-in-locked', 422],
      ['busy', 503],
      ['internal', 500],
    ])('the password is gone after %s', async (slug, status) => {
      await render();
      await confirmClose();
      await answer('/me/closure', problem(slug, status), status, 'POST');
      await whoIs(ana);
      expect(input('close-password').value).toBe('');
      expect(input('close-password').type).toBe('password');
      expect(text()).not.toContain('Error: Enter your password');
      await press('Close my account…');
      expect(text()).toContain('Error: Enter your password');
      expect(closures()).toHaveLength(0);
    });
  });

  it('leaves for the refused page for staff, and the signed-out page for nobody', async () => {
    await render();
    let refreshed = TestBed.inject(AuthStore).refresh();
    await whoIs({ ...ben, role: 'TEACHER' });
    await refreshed;
    await settle();
    expect(navigateByUrl).toHaveBeenCalledWith('/office/forbidden', { skipLocationChange: true });
    refreshed = TestBed.inject(AuthStore).refresh();
    await whoIs(null);
    await refreshed;
    await settle();
    expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/my/account' } });
  });
});
