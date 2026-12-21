import { TestBed } from '@angular/core/testing';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { LoginPage } from './login-page';

/**
 * Also the ADR-011 spike evidence: Signal Forms [formField] + Angular Material matInput
 * (value binding, mat-error display, error state, ARIA wiring).
 */
describe('LoginPage', () => {
  let loader: HarnessLoader;
  let element: HTMLElement;
  const auth = { signIn: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthStore, useValue: auth }],
    });
    const fixture = TestBed.createComponent(LoginPage);
    fixture.componentRef.setInput('returnUrl', '/admin/users');
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  async function fill(email: string, password: string) {
    const [emailInput, passwordInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue(email);
    await passwordInput.setValue(password);
  }

  async function submit() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
  }

  it('shows no errors before the user submits', async () => {
    const fields = await loader.getAllHarnesses(MatFormFieldHarness);
    for (const field of fields) {
      expect(await field.hasErrors()).toBe(false);
    }
  });

  it('shows required errors and an error summary after an empty submit', async () => {
    await submit();
    const [emailField, passwordField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['Enter your email address']);
    expect(await passwordField.getTextErrors()).toEqual(['Enter your password']);
    expect(element.querySelector('app-error-summary')?.textContent).toContain('There is a problem');
    // Material links the error to the input (it omits aria-invalid on empty required fields by design).
    const describedBy = element.querySelector('#login-email')?.getAttribute('aria-describedby') ?? '';
    const errorId = element.querySelector('mat-error')?.id ?? 'missing';
    expect(describedBy.split(' ')).toContain(errorId);
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('shows a format error after blur once a value is entered', async () => {
    const [emailInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue('not-an-email');
    await emailInput.blur();
    const [emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual([
      'Enter an email address in the correct format, like name@example.com',
    ]);
  });

  it('signs in and navigates to the return URL', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    auth.signIn.mockResolvedValue(undefined);
    await fill('admin@example.com', 'correct horse battery');
    await submit();
    expect(auth.signIn).toHaveBeenCalledWith({ email: 'admin@example.com', password: 'correct horse battery' });
    expect(navigate).toHaveBeenCalledWith('/admin/users');
  });

  it('shows a generic message for wrong credentials', async () => {
    auth.signIn.mockRejectedValue(new ApiError(401, null));
    await fill('admin@example.com', 'wrong password!');
    await submit();
    expect(element.querySelector('app-error-summary')?.textContent).toContain('Email or password is incorrect');
  });
});
