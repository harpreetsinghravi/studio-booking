import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideRouter } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { StudioStore } from '../../core/studio/studio-store';
import { ForgotPasswordPage } from './forgot-password-page';
import { ForgotPasswordStore } from './forgot-password-store';

describe('ForgotPasswordPage', () => {
  const store = { requestLink: vi.fn() };
  const auth = { isAuthenticated: signal(false), isStaff: signal(false), refreshCsrfToken: vi.fn() };
  let fixture: ReturnType<typeof TestBed.createComponent<ForgotPasswordPage>>;
  let element: HTMLElement;

  beforeEach(async () => {
    vi.clearAllMocks();
    auth.isAuthenticated.set(false);
    auth.isStaff.set(false);
    TestBed.configureTestingModule({
      imports: [ForgotPasswordPage],
      providers: [
        provideRouter([]),
        { provide: ForgotPasswordStore, useValue: store },
        { provide: AuthStore, useValue: auth },
        {
          provide: StudioStore,
          useValue: { name: signal('Fig Street Pottery'), details: signal({ phone: '(212) 555-0147' }) },
        },
      ],
    });
    fixture = TestBed.createComponent(ForgotPasswordPage);
    element = fixture.nativeElement;
    await fixture.whenStable();
  });

  async function fill(address: string) {
    await (await TestbedHarnessEnvironment.loader(fixture).getHarness(MatInputHarness)).setValue(address);
  }
  const click = () => element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
  async function send() {
    click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  const summary = () => element.querySelector('app-error-summary')?.textContent ?? '';

  it.each([
    [false, 'Back to My account', '/my/account'],
    [true, 'Back to your profile', '/office/profile'],
  ])(
    'leads somebody signed in back to where they came from, without signing them out (staff: %s)',
    async (staff, text, href) => {
      auth.isAuthenticated.set(true);
      auth.isStaff.set(staff);
      fixture.componentRef.setInput('from', 'account');
      await fixture.whenStable();
      const back = [...element.querySelectorAll('a')].find((a) => a.textContent?.trim() === text);
      expect(back?.getAttribute('href')).toBe(href);
      expect(element.textContent).not.toContain('Back to sign in');
      expect(element.textContent).toContain('signs you out everywhere, here too');
      store.requestLink.mockResolvedValue(undefined);
      await fill('ana@example.com');
      await send();
      expect(element.textContent).toContain(text);
      expect(element.textContent).not.toContain('Back to sign in');
    },
  );

  it('asks for an email address', async () => {
    await send();
    expect(summary()).toContain('Enter your email address');
    expect(store.requestLink).not.toHaveBeenCalled();
  });

  it('asks for the address that is used to sign in', () => {
    expect(element.querySelector('.lead')?.textContent?.trim()).toBe(
      'Enter the email address you sign in with. We’ll send you a link.',
    );
  });

  it('tells someone who just signed up what the page does for them too (AC-16.6)', () => {
    expect(element.textContent).toContain(
      'Just signed up? Enter your address and we’ll send a new link to choose your password.',
    );
  });

  it('confirms in the same words for any address (AC-06.1, AC-06.2)', async () => {
    store.requestLink.mockResolvedValue(undefined);
    await fill(' zed@example.com ');
    await send();
    expect(store.requestLink).toHaveBeenCalledWith('zed@example.com');
    expect(element.querySelector('[role=status]')?.textContent).toContain(
      'If an account exists for this address, we’ve sent a link',
    );
    expect(element.querySelector('form')).toBeNull();
    expect(document.title).toBe('Reset your password | Fig Street Pottery');
  });

  it('offers another try and the studio phone when nothing arrives', async () => {
    store.requestLink.mockResolvedValue(undefined);
    await fill('ana@exmaple.com');
    await send();
    const help = element.querySelector('.still-nothing');
    expect(help?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Still nothing? Check the address and try again, or call the studio on (212) 555-0147.',
    );
    expect(help?.querySelector('a')?.getAttribute('href')).toBe('tel:2125550147');
    help?.querySelector('button')?.click();
    await fixture.whenStable();
    expect(element.querySelector<HTMLInputElement>('#reset-email')?.value).toBe('ana@exmaple.com');
    expect(summary()).toBe('');
  });

  it('sends one request however often it is pressed while sending', async () => {
    let release = (): void => undefined;
    store.requestLink.mockReturnValue(new Promise<void>((resolve) => (release = resolve)));
    await fill('ana@example.com');
    click();
    fixture.detectChanges();
    // A-03: busy, but still focusable.
    const button = element.querySelector<HTMLButtonElement>('button[type=submit]');
    expect(button?.disabled).toBe(false);
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    click();
    element.querySelector('form')?.requestSubmit();
    release();
    await new Promise((resolve) => setTimeout(resolve));
    expect(store.requestLink).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiError(503, null), 'We couldn’t send the link. Try again in a moment.'],
    [new ApiError(429, null), 'Too many requests. Try again in 15 minutes.'],
    [new ApiError(429, null, 3600), 'Too many requests. Try again in 60 minutes.'],
  ])('reports a failure and sends again when asked (%#)', async (error, text) => {
    store.requestLink.mockRejectedValue(error);
    await fill('ana@example.com');
    await send();
    expect(summary()).toContain(text);
    await send();
    expect(store.requestLink).toHaveBeenCalledTimes(2);
  });
});
