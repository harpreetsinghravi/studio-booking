import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';
import { AuthStore, SignOutUnconfirmed } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { SIGN_OUT_UNCONFIRMED, injectSignOut } from './sign-out';

function setup(answer: boolean) {
  const user = signal({ id: 'u1' });
  const error = vi.fn();
  const isStaff = signal(false);
  const auth = { user, isStaff, signOut: vi.fn().mockResolvedValue(undefined) };
  const open = vi.fn().mockReturnValue({ afterClosed: () => of(answer) });
  const navigate = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthStore, useValue: auth },
      { provide: MatDialog, useValue: { open } },
      { provide: Router, useValue: { navigateByUrl: navigate } },
      { provide: Notifier, useValue: { error } },
    ],
  });
  const page = { unsavedChanges: () => 'what you’ve entered for Pinch pots', discard: vi.fn() };
  const work = TestBed.inject(UnsavedWork);
  work.register(page);
  work.keep('u1', {});
  return {
    signOut: TestBed.runInInjectionContext(injectSignOut),
    isStaff,
    auth,
    user,
    error,
    open,
    page,
    work,
    navigate,
  };
}

describe('sign out with a half-filled form (E-05)', () => {
  it('asks first, and stays signed in on "Keep editing"', async () => {
    const { signOut, auth, open, page } = setup(false);
    await signOut();
    expect(open.mock.calls[0][1].data).toMatchObject({
      message: 'What you’ve entered for Pinch pots will be lost.',
      cancelLabel: 'Keep editing',
    });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(page.discard).not.toHaveBeenCalled();
  });

  it('signs out on "Leave", and keeps nothing', async () => {
    const { signOut, auth, page, work, navigate } = setup(true);
    await signOut();
    expect(auth.signOut).toHaveBeenCalled();
    expect(page.discard).toHaveBeenCalled();
    expect(work.take('u1')).toBeUndefined();
    expect(navigate).toHaveBeenCalledWith('/sign-in', { state: { signedOut: true } });
  });

  it.each([true, false])('tells the sign-in page that the person has signed out (staff: %s)', async (staff) => {
    const { signOut, isStaff, navigate } = setup(true);
    isStaff.set(staff);
    await signOut();
    expect(navigate).toHaveBeenCalledWith('/sign-in', { state: { signedOut: true } });
  });

  it('never signs out the person who signed in while the question was open (S3)', async () => {
    const { signOut, auth, user, open } = setup(true);
    const answer = new Subject<boolean>();
    open.mockReturnValue({ afterClosed: () => answer });
    const done = signOut();
    user.set({ id: 'u2' });
    answer.next(true);
    answer.complete();
    await done;
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('says so when nobody knows whether the session is over (S4)', async () => {
    const { signOut, auth, error, page, navigate } = setup(true);
    auth.signOut.mockRejectedValue(new SignOutUnconfirmed());
    await signOut();
    expect(error).toHaveBeenCalledWith(SIGN_OUT_UNCONFIRMED);
    expect(page.discard).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
