import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { AuthStore } from '../auth/auth-store';
import { RESEND_FAILED, RESEND_UNKNOWN } from '../auth/resend-confirmation';
import { errorInterceptor } from '../http/error-interceptor';
import { Notifier } from '../notifications/notifier';
import { ConfirmBanner } from './confirm-banner';

const eve = { id: 'c1', email: 'eve@example.com', name: 'Eve Novak', role: 'CUSTOMER', status: 'UNCONFIRMED' };
const wait = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [ConfirmBanner],
  template: '<app-confirm-banner /><main><h1 tabindex="-1">Class schedule</h1></main>',
})
class Host {}

describe('ConfirmBanner', () => {
  let backend: HttpTestingController;
  let auth: AuthStore;
  let element: HTMLElement;
  let settle: () => Promise<void>;
  const notifier = { error: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Notifier, useValue: notifier },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthStore);
    const fixture = TestBed.createComponent(Host);
    element = fixture.nativeElement;
    document.body.append(element);
    settle = async () => {
      await wait();
      await fixture.whenStable();
      await wait();
    };
    await signedInAs(eve);
  });

  afterEach(() => document.body.replaceChildren());

  async function signedInAs(user: object) {
    const done = auth.refresh();
    await wait();
    backend.expectOne('/api/v1/auth/me').flush(user);
    await done;
    await settle();
  }

  const button = () => element.querySelector('button') as HTMLButtonElement;
  const status = () => element.querySelector('[role="status"]')?.textContent?.trim();

  async function press() {
    button().focus();
    button().click();
    await settle();
    return backend.expectOne('/api/v1/auth/email-confirmations/resend');
  }

  it('is shown to an unconfirmed customer only', async () => {
    expect(element.textContent).toContain('Confirm your email address.');
    await signedInAs({ ...eve, status: 'ACTIVE' });
    expect(element.querySelector('section')).toBeNull();
  });

  it('asks for one new link, says where it went and keeps the focus on its button', async () => {
    const request = await press();
    expect(request.request.body).toBeNull();
    button().click();
    backend.expectNone('/api/v1/auth/email-confirmations/resend');
    request.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    backend.expectOne('/api/v1/auth/me').flush(eve);
    await settle();
    expect(status()).toBe('We’ve sent a new link to eve@example.com. It works for 24 hours.');
    expect(document.activeElement).toBe(button());
  });

  it.each([
    [0, 'x', RESEND_UNKNOWN],
    [500, 'x', RESEND_UNKNOWN],
    [503, 'busy', RESEND_FAILED],
  ])('claims nothing after a %i (%s), with no second message', async (code, slug, message) => {
    const request = await press();
    if (code === 0) request.error(new ProgressEvent('error'));
    else request.flush({ type: `x/${slug}`, title: 'x', status: code }, { status: code, statusText: 'x' });
    await settle();
    expect(status()).toBe(message);
    expect(notifier.error).not.toHaveBeenCalled();
    expect(button().getAttribute('aria-disabled')).not.toBe('true');
  });

  // The control goes: the focus has to land somewhere.
  it('moves the focus to the page heading when it goes because the address is confirmed', async () => {
    const request = await press();
    request.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    backend.expectOne('/api/v1/auth/me').flush({ ...eve, status: 'ACTIVE' });
    await settle();
    expect(element.querySelector('section')).toBeNull();
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('gives a late answer to nobody else', async () => {
    const request = await press();
    await signedInAs({ ...eve, id: 'c2', email: 'ben@example.com' });
    request.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    backend.expectOne('/api/v1/auth/me').flush({ ...eve, id: 'c2', email: 'ben@example.com' });
    await settle();
    expect(status()).toBe('');
  });
});
