import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatRadioGroupHarness } from '@angular/material/radio/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import type { StaffAccount } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { UnconfirmedChange } from '../../core/http/outcome';
import { ApiError } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { ChangeRoleDialog } from './change-role-dialog';
import { StaffStore } from './staff-store';

const account: StaffAccount = {
  id: 'a2',
  name: 'Mira Chen',
  email: 'mira@example.com',
  role: 'TEACHER',
  status: 'ACTIVE',
  createdAt: '2027-01-01T00:00:00Z',
  version: 3,
};
const refused = (status: number, slug = 'x') =>
  new ApiError(status, { type: `https://example.test/problems/${slug}`, title: 'x', status });

describe('ChangeRoleDialog', () => {
  const value = signal<StaffAccount | undefined>(account);
  const error = signal<Error | undefined>(undefined);
  const resource = {
    hasValue: () => value() !== undefined,
    value: () => value() as StaffAccount,
    error,
    isLoading: () => false,
    headers: () => new HttpHeaders({ ETag: `"${value()?.version}"` }),
    reload: vi.fn(),
  };
  const store = { readAccount: () => resource, changeRole: vi.fn(), apply: vi.fn(), accounts: { reload: vi.fn() } };
  const ref = { close: vi.fn(), afterClosed: () => of(undefined) };
  const notifier = { success: vi.fn(), error: vi.fn() };
  const me = signal({ id: 'a1' });
  const auth = { user: me, refresh: vi.fn().mockResolvedValue(undefined), refreshCsrfToken: vi.fn() };
  const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
  const focusList = vi.fn();
  let fixture: ReturnType<typeof TestBed.createComponent<ChangeRoleDialog>>;
  let element: HTMLElement;
  let loader: HarnessLoader;

  async function open(signedInId = 'a1', data: StaffAccount = account) {
    vi.clearAllMocks();
    value.set(data);
    error.set(undefined);
    me.set({ id: signedInId });
    TestBed.configureTestingModule({
      imports: [ChangeRoleDialog],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { account: data, focusList } },
        { provide: StaffStore, useValue: store },
        { provide: MatDialogRef, useValue: ref },
        { provide: Notifier, useValue: notifier },
        { provide: AuthStore, useValue: auth },
        { provide: Router, useValue: router },
      ],
    });
    fixture = TestBed.createComponent(ChangeRoleDialog);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  }
  const choose = async (label: 'Teacher' | 'Admin') =>
    (await loader.getHarness(MatRadioGroupHarness)).checkRadioButton({ label });
  async function save() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  const summary = () => element.querySelector('app-error-summary')?.textContent ?? '';

  it('shows the current role and what the choice means', async () => {
    await open();
    expect(await (await loader.getHarness(MatRadioGroupHarness)).getCheckedValue()).toBe('TEACHER');
    await choose('Admin');
    expect(element.textContent).toContain(
      'Mira Chen will be able to manage staff accounts the next time they open a page.',
    );
    await choose('Teacher');
    expect(element.textContent).toContain('Current role: Teacher. Admins can also manage staff accounts.');
  });

  it('saves with the ETag of the version shown (AC-05.1)', async () => {
    await open();
    store.changeRole.mockResolvedValue({ ...account, role: 'ADMIN' });
    await choose('Admin');
    await save();
    expect(store.changeRole).toHaveBeenCalledWith(account, 'ADMIN', '"3"', false);
    expect(store.apply).toHaveBeenCalled();
    expect(notifier.success).toHaveBeenCalledWith('Mira Chen is now an admin.');
  });

  it('sends nothing when the role is unchanged', async () => {
    await open();
    await save();
    expect(store.changeRole).not.toHaveBeenCalled();
    expect(ref.close).toHaveBeenCalled();
  });

  it('leaves only the reason and "Close" after the only admin’s own change is refused (AC-05.2)', async () => {
    await open('a2', { ...account, role: 'ADMIN' });
    store.changeRole.mockRejectedValue(refused(422, 'last-admin'));
    await choose('Teacher');
    await save();
    expect(summary()).toContain('You’re the only admin. Make someone else an admin first.');
    expect(element.querySelector('mat-radio-group')).toBeNull();
    expect([...element.querySelectorAll('mat-dialog-actions button')].map((b) => b.textContent?.trim())).toEqual([
      'Close',
    ]);
    expect(store.apply).not.toHaveBeenCalled();
  });

  it('leaves the page after removing your own admin role, without re-reading the list', async () => {
    await open('a2', { ...account, role: 'ADMIN' });
    store.changeRole.mockResolvedValue({ ...account, role: 'TEACHER' });
    await choose('Teacher');
    await save();
    expect(auth.refresh).toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/office/classes');
    expect(store.apply).not.toHaveBeenCalled();
  });

  it('re-reads after a stale version and says nothing was saved (412)', async () => {
    await open();
    store.changeRole.mockRejectedValue(refused(412));
    await choose('Admin');
    await save();
    expect(resource.reload).toHaveBeenCalled();
    expect(store.accounts.reload).toHaveBeenCalled();
    expect(summary()).toContain('changed by someone else. Nothing was saved.');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('keeps the explanation when the re-read brings a newer version', async () => {
    await open();
    store.changeRole.mockRejectedValue(refused(412));
    resource.reload.mockImplementation(() => value.set({ ...account, version: 4 }));
    await choose('Admin');
    await save();
    expect(summary()).toContain('changed by someone else');
  });

  it('shows a load failure with a retry', async () => {
    await open();
    value.set(undefined);
    error.set(new HttpErrorResponse({ status: 503 }));
    await fixture.whenStable();
    element.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    expect(resource.reload).toHaveBeenCalled();
  });

  it('offers only Close for an account that has been deactivated meanwhile', async () => {
    await open();
    value.set({ ...account, status: 'DEACTIVATED' });
    await fixture.whenStable();
    expect(element.textContent).toContain('has been deactivated');
    expect(element.querySelector('button[type=submit]')).toBeNull();
  });

  // R1, R10: a later answer is not the word on an earlier save that got none, also from an earlier opening.
  it.each([
    [412, 'We’re not sure whether your earlier save did that.'],
    [404, 'This account no longer exists.'],
    [503, 'We’re not sure whether Mira Chen is now an admin.'],
  ])('claims nothing on a %i after an unanswered save', async (status, said) => {
    await open();
    store.changeRole.mockRejectedValueOnce(new UnconfirmedChange());
    await choose('Admin');
    await save();
    fixture.destroy();
    store.changeRole.mockRejectedValueOnce(new ApiError(status, null));
    fixture = TestBed.createComponent(ChangeRoleDialog);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
    await choose('Admin');
    await save();
    expect(summary()).toContain(said);
    expect(summary()).not.toContain('Nothing was saved');
    expect(summary()).not.toContain('was not changed');
  });
});
