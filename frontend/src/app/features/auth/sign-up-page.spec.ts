import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { ReturnClass } from '../../core/auth/return-class';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { SIGN_UP_MESSAGES, SignUpPage } from './sign-up-page';
import { NOT_CREATED, UNKNOWN } from './sign-up-store';

const PASSWORD = 'a long enough phrase';
const wait = () => new Promise((resolve) => setTimeout(resolve));

describe('SignUpPage (SCR-03)', () => {
  let backend: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<SignUpPage>>;
  let element: HTMLElement;
  const notifier = { error: vi.fn(), info: vi.fn() };

  async function render(returnPath?: string) {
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
    fixture = TestBed.createComponent(SignUpPage);
    if (returnPath) fixture.componentRef.setInput('return', returnPath);
    element = fixture.nativeElement;
    document.body.append(element);
    await settle();
  }

  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  async function settle() {
    await wait();
    TestBed.tick();
    await wait();
  }

  const field = (id: string) => element.querySelector(`#sign-up-${id}`) as HTMLInputElement;
  const errorOf = (id: string) =>
    field(id).closest('app-field, .adult')?.querySelector('mat-error, .adult-error')?.textContent?.trim();
  const summary = () =>
    [...element.querySelectorAll('app-error-summary li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());

  async function fill(values: Partial<Record<'name' | 'email' | 'password' | 'phone', string>> = {}, adult = true) {
    const all = { name: 'Eve Novak', email: 'eve@example.com', password: PASSWORD, phone: '', ...values };
    for (const [id, value] of Object.entries(all)) {
      field(id).value = value;
      field(id).dispatchEvent(new Event('input'));
    }
    if (field('adult').checked !== adult) field('adult').click();
    await settle();
  }

  async function submit() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await settle();
  }

  const request = () => backend.expectOne('/api/v1/auth/sign-up');
  const refuse = async (status: number, slug: string, extra: object = {}) => {
    request().flush({ type: `x/${slug}`, title: 'x', status, ...extra }, { status, statusText: 'x' });
    await settle();
  };

  it('shows the privacy notice and the terms before the button (AC-15.5)', async () => {
    await render();
    const button = element.querySelector('button[type=submit]') as HTMLElement;
    for (const href of ['/privacy', '/terms']) {
      const link = element.querySelector(`a[href="${href}"]`) as HTMLElement;
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('sends what the contract takes and says where the link went', async () => {
    await render();
    await fill({ name: ' Eve Novak ', email: '  eve@example.com ', phone: ' 555-0142 ' });
    await submit();
    const sent = request();
    expect(sent.request.body).toEqual({
      name: 'Eve Novak',
      email: 'eve@example.com',
      password: PASSWORD,
      phone: '555-0142',
      adultConfirmed: true,
    });
    sent.flush({ id: 'c1', status: 'UNCONFIRMED' }, { status: 201, statusText: 'Created' });
    await settle();
    expect(element.textContent).toContain('We’ve sent a link to eve@example.com. It works for 24 hours.');
    expect(document.activeElement?.textContent?.trim()).toBe('Check your email');
    expect(document.title).toContain('Check your email');
  });

  it('sends no phone as none', async () => {
    await render();
    await fill();
    await submit();
    expect(request().request.body).toMatchObject({ phone: null });
  });

  it('refuses without the 18+ confirmation and sends nothing (AC-15.2)', async () => {
    await render();
    await fill({}, false);
    await submit();
    backend.expectNone('/api/v1/auth/sign-up');
    expect(errorOf('adult')).toBe(`Error: ${SIGN_UP_MESSAGES.adult}`);
    expect(field('adult').getAttribute('aria-invalid')).toBe('true');
    expect(summary()).toEqual([SIGN_UP_MESSAGES.adult]);
    expect(document.activeElement?.tagName).toBe('APP-ERROR-SUMMARY');
  });

  it('shows each of the three errors at its field (AC-15.3)', async () => {
    await render();
    await fill({ email: 'eve@example', password: 'x'.repeat(14), phone: 'abc' });
    await submit();
    expect(errorOf('email')).toBe('Error: Enter an email address like name@example.com');
    expect(errorOf('password')).toBe(`Error: ${SIGN_UP_MESSAGES.short}`);
    expect(errorOf('phone')).toBe(`Error: ${SIGN_UP_MESSAGES.phone}`);
    backend.expectNone('/api/v1/auth/sign-up');
  });

  it('counts a password in characters, not UTF-16 units', async () => {
    await render();
    await fill({ password: '🏺'.repeat(15) });
    await submit();
    request();
  });

  it('says an address is taken, with both ways on (AC-15.4)', async () => {
    await render();
    await fill();
    await submit();
    await refuse(409, 'email-in-use');
    expect(errorOf('email')).toBe(`Error: ${SIGN_UP_MESSAGES.inUse} Sign in or reset your password.`);
    expect(summary()).toEqual([`${SIGN_UP_MESSAGES.inUse} Sign in or reset your password.`]);
    expect([...element.querySelectorAll('app-error-summary a')].map((a) => a.getAttribute('href'))).toEqual([
      '#sign-up-email',
      '/sign-in',
      '/forgot-password',
    ]);
  });

  // R3: the form was still open here when the person signed in in another tab.
  it('takes someone who is signed in by now to their own page, and says why', async () => {
    await render();
    await fill();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await submit();
    request().flush({ type: 'x/forbidden', title: 'x', status: 403 }, { status: 403, statusText: 'x' });
    await settle();
    backend
      .expectOne('/api/v1/auth/me')
      .flush({ id: 'c9', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' });
    await settle();
    expect(navigate).toHaveBeenCalledWith('/my/bookings');
    expect(notifier.info).toHaveBeenCalledWith('You’re already signed in as Ana Ruiz.');
  });

  it('puts the server’s field errors in the form’s words', async () => {
    await render();
    await fill();
    await submit();
    await refuse(400, 'validation', { errors: [{ field: 'password', code: 'common-password', message: 'x' }] });
    expect(errorOf('password')).toBe(`Error: ${SIGN_UP_MESSAGES.common}`);
  });

  it.each([
    [503, 'busy', NOT_CREATED],
    [500, 'x', UNKNOWN],
    [429, 'rate-limited', 'Too many attempts. Try again in 15 minutes.'],
  ])('keeps the entries and says what is true after a %i', async (status, slug, message) => {
    await render();
    await fill();
    await submit();
    await refuse(status, slug);
    expect(summary()).toEqual([message]);
    expect(field('password').value).toBe(PASSWORD);
    expect(notifier.error).not.toHaveBeenCalled();
    // The same entries can be sent again.
    await submit();
    request();
  });

  it('says an earlier attempt may have made the account, after no answer', async () => {
    await render();
    await fill();
    await submit();
    request().error(new ProgressEvent('error'));
    await settle();
    expect(summary()).toEqual([UNKNOWN]);
    await submit();
    await refuse(409, 'email-in-use');
    expect(summary()[0]).toContain(SIGN_UP_MESSAGES.inUseAfterNoAnswer);
  });

  it.each(['created', 'refused'])('does nothing to the next page when the answer comes late (%s)', async (answer) => {
    await render();
    await fill();
    await submit();
    const sent = request();
    fixture.destroy();
    document.title = 'Elsewhere';
    if (answer === 'created') sent.flush({ id: 'c1', status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
    else sent.flush({ type: 'x/email-in-use', title: 'x', status: 409 }, { status: 409, statusText: 'x' });
    await settle();
    expect(document.title).toBe('Elsewhere');
  });

  it('remembers the class that was left, for the page the email opens', async () => {
    await render('/classes/k1');
    backend.expectOne('/api/v1/classes/k1').flush({ id: 'k1', title: 'Pinch pots' });
    await fill();
    await submit();
    request().flush({ id: 'c1', status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
    await settle();
    expect(TestBed.inject(ReturnClass).read()).toEqual({ path: '/classes/k1', title: 'Pinch pots' });
    expect(element.querySelector('a[href="/sign-in?return=%2Fclasses%2Fk1"]')).not.toBeNull();
  });

  it('shows and hides the password without losing the focus', async () => {
    await render();
    const toggle = element.querySelector('button[aria-label="Show password"]') as HTMLButtonElement;
    toggle.focus();
    toggle.click();
    await settle();
    expect(field('password').type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(toggle);
  });
});
