import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client } from '../../api/client.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { ConfirmEmailPage } from './confirm-email-page';

const TOKEN = 'a'.repeat(43);
const OTHER = 'b'.repeat(43);
const eve = { id: 'c1', email: 'eve@example.com', name: 'Eve Novak', role: 'CUSTOMER', status: 'UNCONFIRMED' };
const wait = () => new Promise((resolve) => setTimeout(resolve));

@Component({ template: 'elsewhere' })
class Elsewhere {}

describe('ConfirmEmailPage (SCR-05)', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  let element: HTMLElement;
  const notifier = { error: vi.fn() };

  async function open(url: string, user?: object) {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'confirm-email', component: ConfirmEmailPage },
          { path: 'elsewhere', component: Elsewhere },
        ]),
        { provide: Notifier, useValue: notifier },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    if (user) await signIn(user);
    harness = await RouterTestingHarness.create();
    element = harness.fixture.nativeElement;
    document.body.append(element);
    await harness.navigateByUrl(url);
    await settle();
  }

  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  async function signIn(user: object) {
    const done = TestBed.inject(AuthStore).refresh();
    await wait();
    backend.expectOne('/api/v1/auth/me').flush(user);
    await done;
  }

  async function settle() {
    await wait();
    TestBed.tick();
    await wait();
  }

  const heading = () => element.querySelector('h1') as HTMLElement;
  const use = () => backend.expectOne('/api/v1/auth/email-confirmations');
  const resend = () => backend.expectOne('/api/v1/auth/email-confirmations/resend');
  const answer = async (outcome = 'CONFIRMED') => {
    use().flush({ outcome, purpose: 'CONFIRM_EMAIL' });
    await settle();
  };
  const refuse = async (slug: string, status = 422) => {
    use().flush({ type: `x/${slug}`, title: 'x', status }, { status, statusText: 'x' });
    await settle();
  };
  const button = (name: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;

  it('uses the token from the fragment and takes it out of the address at once', async () => {
    await open(`/confirm-email#token=${TOKEN}`);
    expect(TestBed.inject(Router).url).toBe('/confirm-email');
    const sent = use();
    expect(sent.request.body).toEqual({ token: TOKEN });
    expect(element.textContent).toContain('Checking your link…');
    sent.flush({ outcome: 'CONFIRMED', purpose: 'CONFIRM_EMAIL' });
    await settle();
    expect(heading().textContent?.trim()).toBe('Your email is confirmed');
    expect(document.activeElement).toBe(heading());
    expect(document.title).toContain('Your email is confirmed');
    expect(element.querySelector('a[href="/sign-in"]')?.textContent).toContain('Sign in');
    // Booking isn't open: nothing says it can be done now.
    expect(element.textContent).toContain('Online booking isn’t open yet.');
  });

  it('brings a signed-in customer’s status up to date', async () => {
    await open(`/confirm-email#token=${TOKEN}`, eve);
    await answer();
    backend.expectOne('/api/v1/auth/me').flush({ ...eve, status: 'ACTIVE' });
    await settle();
    expect(TestBed.inject(AuthStore).isUnconfirmed()).toBe(false);
  });

  it('offers the way back to the class the person signed up from', async () => {
    localStorage.setItem(
      'return-class',
      JSON.stringify({ path: '/classes/k1', title: 'Pinch pots', until: Date.now() + 1000 }),
    );
    await open(`/confirm-email#token=${TOKEN}`);
    await answer();
    expect(element.querySelector('a[href="/sign-in?return=%2Fclasses%2Fk1"]')).not.toBeNull();
  });

  it.each([
    ['link-expired', 'This link has expired', 'Confirmation links work for 24 hours.'],
    ['link-superseded', 'This link no longer works', 'You asked for a newer link.'],
  ])('offers the holder of a %s link a new one (AC-16.2, AC-16.3)', async (slug, title, body) => {
    await open(`/confirm-email#token=${TOKEN}`);
    await refuse(slug);
    expect(heading().textContent?.trim()).toBe(title);
    expect(element.textContent).toContain(body);
    button('Send a new link').focus();
    button('Send a new link').click();
    await settle();
    const sent = resend();
    expect(sent.request.body).toEqual({ token: TOKEN });
    sent.flush(null, { status: 202, statusText: 'x' });
    await settle();
    expect(element.querySelector('p.resent[role="status"]')?.textContent).toContain('We’ve sent a new link');
    expect(document.activeElement).toBe(button('Send a new link'));
  });

  it('says an address is already confirmed (AC-16.4)', async () => {
    await open(`/confirm-email#token=${TOKEN}`);
    await answer('ALREADY_CONFIRMED');
    expect(heading().textContent?.trim()).toBe('Your email is already confirmed');
  });

  it.each(['/confirm-email', '/confirm-email#token=short'])('sends nothing for %s', async (url) => {
    await open(url);
    backend.expectNone('/api/v1/auth/email-confirmations');
    expect(heading().textContent?.trim()).toBe('We can’t use this link');
    // Nobody to send a link to: signing in says who asks.
    expect(button('Send a new link')).toBeUndefined();
    expect(element.textContent).toContain('Sign in to get a new link');
  });

  it('sends a signed-in customer a link for their own account after a dead one that is not theirs to renew', async () => {
    await open(`/confirm-email#token=${TOKEN}`, eve);
    await refuse('link-invalid');
    button('Send a new link').click();
    await settle();
    const sent = resend();
    expect(sent.request.body).toBeNull();
    sent.flush(null, { status: 202, statusText: 'x' });
    await settle();
    backend.expectOne('/api/v1/auth/me').flush(eve);
    await settle();
    expect(element.textContent).toContain('We’ve sent a new link to eve@example.com.');
  });

  it('tells a signed-in staff member why the link does nothing, without the refusal page', async () => {
    await open(`/confirm-email#token=${TOKEN}`, { ...eve, role: 'TEACHER', status: 'ACTIVE' });
    await refuse('forbidden', 403);
    // The interceptor would otherwise re-read the session and leave for the 403 page.
    backend.expectNone('/api/v1/auth/me');
    expect(heading().textContent?.trim()).toBe('This link is for a customer account');
    expect(TestBed.inject(Router).url).toBe('/confirm-email');
  });

  it.each([0, 503])('offers to try again after a %i and keeps the focus on the heading', async (status) => {
    await open(`/confirm-email#token=${TOKEN}`);
    const first = use();
    if (status === 0) first.error(new ProgressEvent('error'));
    else first.flush({ type: 'x/busy', title: 'x', status }, { status, statusText: 'x' });
    await settle();
    expect(heading().textContent?.trim()).toBe('We couldn’t check your link');
    expect(notifier.error).not.toHaveBeenCalled();
    button('Try again').click();
    await settle();
    expect(document.activeElement).toBe(heading());
    await answer('ALREADY_CONFIRMED');
    expect(document.activeElement).toBe(heading());
  });

  it('drops the answer for a link that was replaced by a newer one', async () => {
    await open(`/confirm-email#token=${TOKEN}`);
    const first = use();
    await harness.navigateByUrl(`/confirm-email#token=${OTHER}`);
    await settle();
    const second = use();
    expect(second.request.body).toEqual({ token: OTHER });
    second.flush({ outcome: 'CONFIRMED', purpose: 'CONFIRM_EMAIL' });
    await settle();
    first.flush({ type: 'x/link-expired', title: 'x', status: 422 }, { status: 422, statusText: 'x' });
    await settle();
    expect(heading().textContent?.trim()).toBe('Your email is confirmed');
  });

  it('leaves the next page alone when the answer comes late', async () => {
    await open(`/confirm-email#token=${TOKEN}`);
    const sent = use();
    await harness.navigateByUrl('/elsewhere');
    document.title = 'Elsewhere';
    sent.flush({ outcome: 'CONFIRMED', purpose: 'CONFIRM_EMAIL' });
    await settle();
    expect(document.title).toBe('Elsewhere');
  });
});
