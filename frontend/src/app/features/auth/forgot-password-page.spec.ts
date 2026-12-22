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
  const auth = { isAuthenticated: signal(false), refreshCsrfToken: vi.fn() };
  let fixture: ReturnType<typeof TestBed.createComponent<ForgotPasswordPage>>;
  let element: HTMLElement;

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [ForgotPasswordPage],
      providers: [
        provideRouter([]),
        { provide: ForgotPasswordStore, useValue: store },
        { provide: AuthStore, useValue: auth },
        { provide: StudioStore, useValue: { name: signal('Fig Street Pottery') } },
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

  it('asks for an email address', async () => {
    await send();
    expect(summary()).toContain('Enter your email address');
    expect(store.requestLink).not.toHaveBeenCalled();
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

  it('sends one request however often it is pressed while sending', async () => {
    let release = (): void => undefined;
    store.requestLink.mockReturnValue(new Promise<void>((resolve) => (release = resolve)));
    await fill('ana@example.com');
    click();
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
