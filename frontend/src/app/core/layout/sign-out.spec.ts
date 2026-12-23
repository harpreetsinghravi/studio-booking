import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { Notifier } from '../notifications/notifier';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { injectSignOut } from './sign-out';

function setup(answer: boolean) {
  const auth = { signOut: vi.fn().mockResolvedValue(undefined) };
  const open = vi.fn().mockReturnValue({ afterClosed: () => of(answer) });
  const navigate = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthStore, useValue: auth },
      { provide: MatDialog, useValue: { open } },
      { provide: Router, useValue: { navigateByUrl: navigate } },
      { provide: Notifier, useValue: { error: vi.fn() } },
    ],
  });
  const page = { unsavedChanges: () => 'what you’ve entered for Pinch pots', discard: vi.fn() };
  const work = TestBed.inject(UnsavedWork);
  work.register(page);
  work.keep('u1', {});
  return { signOut: TestBed.runInInjectionContext(injectSignOut), auth, open, page, work, navigate };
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
    expect(navigate).toHaveBeenCalledWith('/sign-in');
  });
});
