import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { ReturnClass } from '../../core/auth/return-class';
import { errorInterceptor } from '../../core/http/error-interceptor';
import { Notifier } from '../../core/notifications/notifier';
import { RESEND_MESSAGES, SIGN_UP_MESSAGES, SignUpPage } from './sign-up-page';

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

  const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
  const field = (id: string) => element.querySelector(`#sign-up-${id}`) as HTMLInputElement;
  const errorOf = (id: string) =>
    field(id).closest('app-field, .adult')?.querySelector('mat-error, .adult-error')?.textContent?.trim();
  const summary = () =>
    [...element.querySelectorAll('app-error-summary li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());

  async function fill(values: Partial<Record<'name' | 'email' | 'phone', string>> = {}, adult = true) {
    const all = { name: 'Eve Novak', email: 'eve@example.com', phone: '', ...values };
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

  it('asks for no password, and says that one is chosen through the email (CR-2)', async () => {
    await render();
    expect(element.querySelector('input[type=password]')).toBeNull();
    expect(element.textContent).toContain('We’ll email you a link');
  });

  it('sends what the contract takes and says what to do with the link (AC-15.1)', async () => {
    await render();
    await fill({ name: ' Eve Novak ', email: '  eve@example.com ', phone: ' 555-0142 ' });
    await submit();
    const sent = request();
    expect(sent.request.body).toEqual({
      name: 'Eve Novak',
      email: 'eve@example.com',
      phone: '555-0142',
      adultConfirmed: true,
    });
    sent.flush({ status: 'UNCONFIRMED' }, { status: 201, statusText: 'Created' });
    await settle();
    expect(text()).toContain(
      'We’ve sent a link to eve@example.com. Open it to choose your password. It works for 24 hours.',
    );
    expect(text()).toContain('Nothing arrived? Check your spam folder.');
    expect(document.activeElement?.textContent?.trim()).toBe('Check your email');
    expect(document.title).toContain('Check your email');
    // Nothing is signed in, and no filled button pulls away from the inbox.
    expect(element.querySelector('.mat-mdc-unelevated-button')).toBeNull();
    expect(element.querySelector('a[href="/sign-in"]')).toBeNull();
    expect(element.querySelector('a[href="/"]')?.textContent?.trim()).toBe('See the schedule');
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
    await fill({ name: '', email: 'eve@example', phone: 'abc' });
    await submit();
    expect(errorOf('email')).toBe('Error: Enter an email address like name@example.com');
    expect(errorOf('name')).toBe(`Error: ${SIGN_UP_MESSAGES.name}`);
    expect(errorOf('phone')).toBe(`Error: ${SIGN_UP_MESSAGES.phone}`);
    backend.expectNone('/api/v1/auth/sign-up');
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
    await refuse(400, 'validation', { errors: [{ field: 'adultConfirmed', code: 'adult-required', message: 'x' }] });
    expect(errorOf('adult')).toBe(`Error: ${SIGN_UP_MESSAGES.adult}`);
  });

  it.each([
    [503, 'busy', SIGN_UP_MESSAGES.notCreated],
    [500, 'x', SIGN_UP_MESSAGES.unknown],
    [429, 'rate-limited', 'Too many attempts. Try again in 15 minutes.'],
  ])('keeps the entries and says what is true after a %i', async (status, slug, message) => {
    await render();
    await fill();
    await submit();
    await refuse(status, slug);
    expect(summary()).toEqual([message]);
    expect(field('email').value).toBe('eve@example.com');
    expect(notifier.error).not.toHaveBeenCalled();
    // The same entries can be sent again.
    await submit();
    request();
  });

  it('claims nothing after no answer, and can be sent again', async () => {
    await render();
    await fill();
    await submit();
    request().error(new ProgressEvent('error'));
    await settle();
    expect(summary()).toEqual([SIGN_UP_MESSAGES.unknown]);
    await submit();
    request();
  });

  it.each(['created', 'refused'])('does nothing to the next page when the answer comes late (%s)', async (answer) => {
    await render();
    await fill();
    await submit();
    const sent = request();
    fixture.destroy();
    document.title = 'Elsewhere';
    if (answer === 'created') sent.flush({ status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
    else sent.flush({ type: 'x/email-in-use', title: 'x', status: 409 }, { status: 409, statusText: 'x' });
    await settle();
    expect(document.title).toBe('Elsewhere');
  });

  it('remembers the class that was left, for the page the email opens', async () => {
    await render('/classes/k1');
    backend.expectOne('/api/v1/classes/k1').flush({ id: 'k1', title: 'Pinch pots' });
    await fill();
    await submit();
    request().flush({ status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
    await settle();
    expect(TestBed.inject(ReturnClass).read()).toEqual({ path: '/classes/k1', title: 'Pinch pots' });
  });

  describe('on "Check your email"', () => {
    const button = (name: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
    const status = () => element.querySelector('[role=status].resent')?.textContent?.replace(/\s+/g, ' ').trim();
    const created = async () => {
      request().flush({ status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
      await settle();
    };

    async function arrive() {
      await render();
      await fill({ phone: '555-0142' });
      await submit();
      await created();
    }

    async function sendAgain() {
      button('Send it again').focus();
      button('Send it again').click();
      await settle();
    }

    it('repeats the same sign-up, keeps the focus and does not claim that an email went', async () => {
      await arrive();
      await sendAgain();
      expect(button('Sending…').getAttribute('aria-disabled')).toBe('true');
      button('Sending…').click();
      const sent = request();
      expect(sent.request.body).toEqual({
        name: 'Eve Novak',
        email: 'eve@example.com',
        phone: '555-0142',
        adultConfirmed: true,
      });
      sent.flush({ status: 'UNCONFIRMED' }, { status: 201, statusText: 'x' });
      await settle();
      expect(status()).toBe(RESEND_MESSAGES.done);
      expect(document.activeElement).toBe(button('Send it again'));
    });

    it.each([
      [503, 'busy', RESEND_MESSAGES.failed],
      [500, 'x', RESEND_MESSAGES.unknown],
      [429, 'rate-limited', 'Too many attempts. Try again in 15 minutes.'],
    ])('says what is true after a %i', async (code, slug, message) => {
      await arrive();
      await sendAgain();
      await refuse(code, slug);
      expect(status()).toBe(message);
      expect(element.querySelector('.resent')?.classList).toContain('failed');
      expect(notifier.error).not.toHaveBeenCalled();
    });

    it('offers both ways into an account that exists by now', async () => {
      await arrive();
      await sendAgain();
      await refuse(409, 'email-in-use');
      expect(status()).toBe('eve@example.com already has an account. Sign in or reset your password.');
      // Nothing beside it says that a link is on its way (N7, P2), and the focus is on the heading, not lost.
      expect(text()).not.toContain('Check your email');
      expect(document.title).toContain('You already have an account');
      expect(text()).not.toContain('We’ve sent a link');
      expect([...element.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
        'Wrong address? Go back and correct it',
      ]);
      expect(document.activeElement).toBe(element.querySelector('h1'));
      expect(document.activeElement?.textContent?.trim()).toBe('You already have an account');
      expect([...element.querySelectorAll('.resent a')].map((a) => a.getAttribute('href'))).toEqual([
        '/sign-in',
        '/forgot-password',
      ]);
    });

    it('goes back to the form with the entries kept, and the focus on the address', async () => {
      await arrive();
      button('Wrong address? Go back and correct it').click();
      await settle();
      expect(field('name').value).toBe('Eve Novak');
      expect(field('phone').value).toBe('555-0142');
      expect(field('adult').checked).toBe(true);
      expect(document.activeElement).toBe(field('email'));
      expect(document.title).toContain('Create an account');
      expect(element.querySelector('app-error-summary')).toBeNull();
      await fill({ email: 'eva@example.com' });
      await submit();
      expect(request().request.body).toMatchObject({ email: 'eva@example.com' });
    });

    it('drops the answer about an address that has been corrected meanwhile', async () => {
      await arrive();
      await sendAgain();
      const late = request();
      button('Wrong address? Go back and correct it').click();
      await settle();
      await fill({ email: 'eva@example.com' });
      await submit();
      await created();
      late.flush({ type: 'x/email-in-use', title: 'x', status: 409 }, { status: 409, statusText: 'x' });
      await settle();
      expect(status()).toBe('');
      expect(button('Send it again').getAttribute('aria-disabled')).not.toBe('true');
    });

    it('does nothing to the next page when the answer comes late', async () => {
      await arrive();
      await sendAgain();
      const late = request();
      fixture.destroy();
      document.title = 'Elsewhere';
      late.flush({ type: 'x/forbidden', title: 'x', status: 403 }, { status: 403, statusText: 'x' });
      await settle();
      backend
        .expectOne('/api/v1/auth/me')
        .flush({ id: 'c9', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' });
      await settle();
      expect(notifier.info).not.toHaveBeenCalled();
      expect(document.title).toBe('Elsewhere');
    });
  });
});
