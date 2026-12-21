import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestBed } from '@angular/core/testing';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { Router, provideRouter } from '@angular/router';
import { ApiError } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { UserEditPage } from './user-edit-page';
import { UsersStore } from './users-store';

/** ADR-011 spike evidence for the ControlValueAccessor path: mat-select (multiple) bound with [formField]. */
describe('UserEditPage (create)', () => {
  let loader: HarnessLoader;
  let element: HTMLElement;
  const store = {
    create: vi.fn(),
    update: vi.fn(),
    one: () => ({
      hasValue: () => false,
      error: () => undefined,
      value: () => undefined,
      headers: () => undefined,
      reload: vi.fn(),
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [UserEditPage],
      providers: [
        provideRouter([]),
        { provide: UsersStore, useValue: store },
        { provide: Notifier, useValue: { success: vi.fn(), error: vi.fn(), announce: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(UserEditPage);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  async function submit() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
  }

  it('shows an error for every required field after an empty submit', async () => {
    const roles = await loader.getHarness(MatSelectHarness);
    await roles.open();
    await roles.clickOptions({ text: 'User' }); // deselect the default role
    await submit();
    const summary = element.querySelector('app-error-summary')?.textContent ?? '';
    expect(summary).toContain('Enter an email address');
    expect(summary).toContain('Enter a display name');
    expect(summary).toContain('Select at least one role');
    expect(summary).toContain('Enter an initial password');
    expect(store.create).not.toHaveBeenCalled();
  });

  it('creates the user with the selected roles and returns to the list', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    store.create.mockResolvedValue({ data: { displayName: 'Grace Hopper' }, etag: '"0"' });
    const [emailInput, nameInput, passwordInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue('grace@example.com');
    await nameInput.setValue('Grace Hopper');
    await passwordInput.setValue('a long initial passphrase');
    const roles = await loader.getHarness(MatSelectHarness);
    await roles.open();
    await roles.clickOptions({ text: 'Administrator' });
    await submit();
    expect(store.create).toHaveBeenCalledWith({
      email: 'grace@example.com',
      displayName: 'Grace Hopper',
      roles: ['ADMIN', 'USER'], // mat-select multiple keeps option order
      initialPassword: 'a long initial passphrase',
    });
    expect(navigate).toHaveBeenCalledWith(['/admin/users']);
  });

  it('shows a duplicate-email conflict on the email field', async () => {
    store.create.mockRejectedValue(
      new ApiError(409, {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'A user with this email address already exists',
      }),
    );
    const [emailInput, nameInput, passwordInput] = await loader.getAllHarnesses(MatInputHarness);
    await emailInput.setValue('grace@example.com');
    await nameInput.setValue('Grace Hopper');
    await passwordInput.setValue('a long initial passphrase');
    await submit();
    const [emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['A user with this email address already exists']);
  });
});
