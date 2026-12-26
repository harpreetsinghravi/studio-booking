import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { MatRadioGroupHarness } from '@angular/material/radio/testing';
import type { ProblemDetail } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { InviteStaffDialog } from './invite-staff-dialog';
import { StaffStore } from './staff-store';

const problem = (status: number, extra: Partial<ProblemDetail> = {}): ProblemDetail => ({
  type: 'https://example.test/problems/x',
  title: 'x',
  status,
  ...extra,
});

describe('InviteStaffDialog', () => {
  const store = { invite: vi.fn(), accounts: { reload: vi.fn() } };
  const ref = { close: vi.fn() };
  const notifier = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
  const auth = { user: () => ({ id: 'a1' }), refreshCsrfToken: vi.fn().mockResolvedValue(undefined) };
  let element: HTMLElement;
  let loader: HarnessLoader;
  let fixture: ReturnType<typeof TestBed.createComponent<InviteStaffDialog>>;

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [InviteStaffDialog],
      providers: [
        { provide: StaffStore, useValue: store },
        { provide: MatDialogRef, useValue: ref },
        { provide: Notifier, useValue: notifier },
        { provide: AuthStore, useValue: auth },
      ],
    });
    fixture = TestBed.createComponent(InviteStaffDialog);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  async function fill(name: string, email: string) {
    const [n, e] = await loader.getAllHarnesses(MatInputHarness);
    await n.setValue(name);
    await e.setValue(email);
  }
  async function send() {
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  const summary = () => element.querySelector('app-error-summary')?.textContent ?? '';

  it('defaults the role to Teacher and explains Admin', async () => {
    const group = await loader.getHarness(MatRadioGroupHarness);
    expect(await group.getCheckedValue()).toBe('TEACHER');
    expect(element.textContent).toContain('Admins can also manage staff accounts.');
  });

  it('saves nothing and shows each field error for an empty name and "mira@" (AC-03.5)', async () => {
    await fill('', 'mira@');
    await send();
    const [nameField, emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await nameField.getTextErrors()).toEqual(['Error: Enter a name']);
    expect(await emailField.getTextErrors()).toEqual(['Error: Enter an email address like name@example.com']);
    expect(summary()).toContain('Enter a name');
    expect(store.invite).not.toHaveBeenCalled();
  });

  it.each(['x@localhost', 'x@b', 'x@example.', 'ana@bücher.example', 'aña@example.com'])(
    'refuses %s before anything is sent (email address rule, CR-1)',
    async (address) => {
      await fill('Mira Chen', address);
      await send();
      const [, emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
      expect(await emailField.getTextErrors()).toEqual(['Error: Enter an email address like name@example.com']);
      expect(summary()).toContain('Enter an email address like name@example.com');
      expect(store.invite).not.toHaveBeenCalled();
    },
  );

  it('sends the invitation with trimmed values and closes with the account (AC-03.1)', async () => {
    const created = { id: 'a2', email: 'mira@example.com' };
    store.invite.mockResolvedValue({ account: created, readBack: false });
    await fill('  Mira Chen ', ' mira@example.com ');
    const group = await loader.getHarness(MatRadioGroupHarness);
    await group.checkRadioButton({ label: 'Admin' });
    await send();
    expect(store.invite).toHaveBeenCalledWith({ name: 'Mira Chen', email: 'mira@example.com', role: 'ADMIN' });
    expect(ref.close).toHaveBeenCalledWith(created);
    expect(notifier.success).toHaveBeenCalledWith('Invitation sent to mira@example.com. The link works for 72 hours.');
  });

  it('shows "This email address is already in use" on the email field (AC-03.4)', async () => {
    store.invite.mockRejectedValue(new ApiError(409, problem(409)));
    await fill('Ana Ruiz', 'ANA@example.com');
    await send();
    const [, emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['Error: This email address is already in use']);
    expect(ref.close).not.toHaveBeenCalled();
    const [name] = await loader.getAllHarnesses(MatInputHarness);
    expect(await name.getValue()).toBe('Ana Ruiz');
  });

  it('maps server field errors onto their fields', async () => {
    store.invite.mockRejectedValue(
      new ApiError(400, problem(400, { errors: [{ field: 'email', code: 'email', message: 'Not an email' }] })),
    );
    await fill('Mira Chen', 'mira@example.com');
    await send();
    const [, emailField] = await loader.getAllHarnesses(MatFormFieldHarness);
    expect(await emailField.getTextErrors()).toEqual(['Error: Not an email']);
  });

  it('reports a failure at form level without losing what was typed', async () => {
    store.invite.mockRejectedValue(new ApiError(500, problem(500)));
    await fill('Mira Chen', 'mira@example.com');
    await send();
    expect(summary()).toContain('We couldn’t send the invitation. Nothing was saved. Try again.');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('does not claim to have sent an invitation that was only found by reading back (N-1)', async () => {
    const older = { id: 'a2', email: 'mira@example.com', createdAt: '2026-01-05T00:00:00Z' };
    store.invite.mockResolvedValue({ account: older, readBack: true });
    await fill('Mira Chen', 'mira@example.com');
    await send();
    expect(notifier.info).toHaveBeenCalledWith(
      'mira@example.com already has an invitation. If the email doesn’t arrive, deactivate the account and invite them again.',
    );
    expect(notifier.success).not.toHaveBeenCalled();
    expect(ref.close).toHaveBeenCalledWith(older);
  });

  it('does not claim that nothing was saved when it cannot tell (E-03)', async () => {
    store.invite.mockRejectedValue(new UnconfirmedChange());
    await fill('Mira Chen', 'mira@example.com');
    await send();
    expect(summary()).toContain(
      'We couldn’t confirm whether the invitation to mira@example.com was sent. Check the list before you try again.',
    );
    expect(summary()).not.toContain('Nothing was saved');
    expect(store.accounts.reload).toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('keeps the busy button focusable and ignores a second press (A-03)', async () => {
    store.invite.mockReturnValue(new Promise(() => undefined));
    await fill('Mira Chen', 'mira@example.com');
    const button = element.querySelector<HTMLButtonElement>('button[type=submit]') as HTMLButtonElement;
    button.click();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(store.invite).toHaveBeenCalledTimes(1);
  });

  it('sends the invitation again after a failed request, without any edit (F-02)', async () => {
    store.invite.mockRejectedValue(new ApiError(503, problem(503)));
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await fill('Mira Chen', 'mira@example.com');
    await send();
    await send();
    expect(store.invite).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledWith('Sending…', 'polite');
  });

  it.each([
    ['success', () => Promise.resolve({ account: { email: 'mira@example.com' }, readBack: false }), 'success'],
    ['failure', () => Promise.reject(new ApiError(500, problem(500))), 'error'],
  ] as const)('still reports the %s when closed while sending (F-04)', async (_case, answer, channel) => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.invite.mockImplementation(() => gate.then(answer));
    await fill('Mira Chen', 'mira@example.com');
    element.querySelector<HTMLButtonElement>('button[type=submit]')?.click();
    fixture.destroy();
    release();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notifier[channel]).toHaveBeenCalled();
  });

  it.each([401, 403])('closes on %i so that the signed-out or refused page is not covered (F-05)', async (status) => {
    store.invite.mockRejectedValue(new ApiError(status, problem(status)));
    await fill('Mira Chen', 'mira@example.com');
    await send();
    expect(ref.close).toHaveBeenCalledWith();
  });

  it('stays open after a CSRF refusal, gets a new token and lets the person send again (N-3)', async () => {
    store.invite.mockRejectedValue(
      new ApiError(403, problem(403, { type: 'https://example.test/problems/csrf-token' })),
    );
    await fill('Mira Chen', 'mira@example.com');
    await send();
    expect(ref.close).not.toHaveBeenCalled();
    expect(auth.refreshCsrfToken).toHaveBeenCalled();
    expect(summary()).toContain('We couldn’t send the invitation. Nothing was saved. Try again.');
    await send();
    expect(store.invite).toHaveBeenCalledTimes(2);
  });

  it('counts characters, not UTF-16 units, for the name limit (F-08)', async () => {
    store.invite.mockResolvedValue({ account: { email: 'mira@example.com' }, readBack: false });
    await fill('🏺'.repeat(100), 'mira@example.com');
    await send();
    expect(store.invite).toHaveBeenCalledTimes(1);
    await fill('🏺'.repeat(101), 'mira@example.com');
    await send();
    expect(store.invite).toHaveBeenCalledTimes(1);
    expect(summary()).toContain('Use 100 characters or fewer');
  });

  // R1, R10: also after the dialog was closed and opened again.
  it('is still unsure about an unanswered invitation when opened again', async () => {
    store.invite.mockRejectedValueOnce(new UnconfirmedChange()).mockRejectedValueOnce(new ApiError(503, null));
    await fill('Mira Chen', 'mira@example.com');
    await send();
    fixture.destroy();
    fixture = TestBed.createComponent(InviteStaffDialog);
    element = fixture.nativeElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
    await fill('Mira Chen', 'Mira@example.com');
    await send();
    expect(summary()).toContain('We’re not sure whether the invitation to Mira@example.com was sent.');
    expect(summary()).not.toContain('Nothing was saved');
  });
});
