import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import type { ProblemDetail, StaffAccount } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { DeactivateStaffDialog } from './deactivate-staff-dialog';
import { UnconfirmedChange } from '../../core/http/outcome';
import { StaffStore } from './staff-store';

const mira: StaffAccount = {
  id: 'a2',
  name: 'Mira Chen',
  email: 'mira@example.com',
  role: 'TEACHER',
  status: 'ACTIVE',
  createdAt: '2027-01-01T00:00:00Z',
  version: 1,
};
const refused = (status: number, slug: string, extra: Partial<ProblemDetail> = {}) =>
  new ApiError(status, { type: `https://example.test/problems/${slug}`, title: 'x', status, ...extra });

describe('DeactivateStaffDialog', () => {
  const store = { deactivate: vi.fn(), apply: vi.fn(), accounts: { reload: vi.fn() } };
  const ref = { close: vi.fn(), afterClosed: () => of(undefined) };
  const notifier = { success: vi.fn(), error: vi.fn() };
  const auth = { user: () => ({ id: 'a1' }), refreshCsrfToken: vi.fn().mockResolvedValue(undefined) };
  const focusList = vi.fn();
  let fixture: ReturnType<typeof TestBed.createComponent<DeactivateStaffDialog>>;
  let element: HTMLElement;

  beforeEach(async () => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [DeactivateStaffDialog],
      providers: [
        provideRouter([]),
        { provide: MAT_DIALOG_DATA, useValue: { account: mira, focusList } },
        { provide: StaffStore, useValue: store },
        { provide: MatDialogRef, useValue: ref },
        { provide: Notifier, useValue: notifier },
        { provide: AuthStore, useValue: auth },
      ],
    });
    fixture = TestBed.createComponent(DeactivateStaffDialog);
    element = fixture.nativeElement;
    await fixture.whenStable();
  });

  const button = () => element.querySelector<HTMLButtonElement>('button.destructive') as HTMLButtonElement;
  async function press() {
    button().click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  const note = () => element.querySelector('app-error-summary')?.textContent ?? '';

  it('names the person and the consequence, with "Keep account" as the safe choice', () => {
    expect(element.textContent).toContain('Deactivate Mira Chen?');
    expect(element.textContent).toContain('Mira Chen will be signed out and can’t sign in again.');
    expect(element.textContent).toContain('This can’t be undone.');
    expect(element.querySelector('[cdkfocusinitial]')?.textContent?.trim()).toBe('Keep account');
    expect(button().textContent?.trim()).toBe('Deactivate Mira Chen');
  });

  it('deactivates once, updates the row, announces it and moves focus to the list (AC-04.1)', async () => {
    const done = { ...mira, status: 'DEACTIVATED' as const, email: null };
    store.deactivate.mockResolvedValue(done);
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    button().click();
    button().click();
    await press();
    expect(store.deactivate).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Deactivating…', 'polite');
    expect(store.apply).toHaveBeenCalledWith(done);
    expect(notifier.success).toHaveBeenCalledWith('Mira Chen’s account is deactivated.');
    expect(focusList).toHaveBeenCalled();
  });

  // PD-51: one text for the whole app, so only the dialog's own "busy" text may be taken away.
  it('leaves what was announced meanwhile where it is', async () => {
    let finish: (done: object) => void = () => undefined;
    store.deactivate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await press();
    void TestBed.inject(LiveAnnouncer).announce('Booking cancelled.');
    finish({ ...mira, status: 'DEACTIVATED', email: null });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.querySelector('.cdk-live-announcer-element')?.textContent).toBe('Booking cancelled.');
  });

  it.each([
    [refused(422, 'self-deactivation'), 'You can’t deactivate yourself while you’re the only admin.'],
    [refused(422, 'last-admin'), 'Mira Chen is the only admin. Make someone else an admin first.'],
    [refused(503, 'x'), 'Mira Chen was not deactivated. Nothing changed. Try again.'],
    [new UnconfirmedChange(), 'We couldn’t confirm whether Mira Chen was deactivated.'],
  ])('shows why nothing was done and stays open (%#)', async (error, text) => {
    store.deactivate.mockRejectedValue(error);
    await press();
    expect(note()).toContain(text);
    expect(ref.close).not.toHaveBeenCalled();
    await press(); // pressing again sends again
    expect(store.deactivate).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1, 'Mira Chen teaches 1 upcoming class. Reassign or cancel it first.'],
    [3, 'Mira Chen teaches 3 upcoming classes. Reassign or cancel them first.'],
  ])('leaves only the reason and "Close" for %i upcoming classes (AC-04.3)', async (upcomingClassCount, text) => {
    store.deactivate.mockRejectedValue(refused(422, 'teaches-upcoming-classes', { upcomingClassCount }));
    await press();
    expect(note()).toContain(text);
    expect(element.querySelector('.consequence')).toBeNull();
    expect([...element.querySelectorAll('mat-dialog-actions button')].map((b) => b.textContent?.trim())).toEqual([
      'Close',
    ]);
    expect(ref.close).not.toHaveBeenCalled();
    // AC-04.3: the refusal leads to the classes (K7).
    const link = element.querySelector<HTMLAnchorElement>('app-error-summary a');
    expect(link?.textContent).toBe('See classes');
    expect(link?.getAttribute('href')).toBe('/office/classes?teacher=a2');
  });

  it('closes when the person goes to another page', async () => {
    await TestBed.inject(Router)
      .navigateByUrl('/office/classes')
      .catch(() => false);
    expect(ref.close).toHaveBeenCalled();
  });

  it.each([[refused(422, 'last-admin')], [refused(503, 'x')]])(
    'offers no link to the classes for another refusal (%#)',
    async (error) => {
      store.deactivate.mockRejectedValue(error);
      await press();
      expect(element.querySelector('app-error-summary a')).toBeNull();
    },
  );

  // R1, R10: also after the dialog was closed and opened again.
  it('is still unsure when the dialog is opened again', async () => {
    store.deactivate.mockRejectedValueOnce(new UnconfirmedChange()).mockRejectedValueOnce(refused(503, 'x'));
    await press();
    const again = TestBed.createComponent(DeactivateStaffDialog);
    const host = again.nativeElement as HTMLElement;
    await again.whenStable();
    host.querySelector<HTMLButtonElement>('button.destructive')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await again.whenStable();
    expect(host.textContent).toContain('We’re not sure whether Mira Chen was deactivated.');
    expect(host.textContent).not.toContain('Nothing changed');
  });

  it('gets a new token after a CSRF refusal', async () => {
    store.deactivate.mockRejectedValue(refused(403, 'csrf-token'));
    await press();
    expect(auth.refreshCsrfToken).toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();
  });

  it.each([401, 403])('closes on %i so that the system page is not covered', async (status) => {
    store.deactivate.mockRejectedValue(refused(status, 'x'));
    await press();
    expect(ref.close).toHaveBeenCalled();
  });

  it.each([
    ['success', () => Promise.resolve(mira), 'success'],
    ['failure', () => Promise.reject(refused(503, 'x')), 'error'],
  ] as const)('still reports the %s when closed while sending', async (_case, answer, channel) => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.deactivate.mockImplementation(() => gate.then(answer));
    button().click();
    fixture.destroy();
    release();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notifier[channel]).toHaveBeenCalled();
  });
});
