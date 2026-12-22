import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { AuthStore } from '../../core/auth/auth-store';
import { unsavedChangesGuard } from './unsaved-changes-guard';

async function run(options: { lost: string | null; signedIn?: boolean; next?: string; answer?: boolean }) {
  const open = vi.fn().mockReturnValue({ afterClosed: () => of(options.answer) });
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthStore, useValue: { isAuthenticated: signal(options.signedIn ?? true) } },
      { provide: MatDialog, useValue: { open } },
    ],
  });
  const result = TestBed.runInInjectionContext(() =>
    unsavedChangesGuard(
      { unsavedChanges: () => options.lost },
      {} as ActivatedRouteSnapshot,
      {} as RouterStateSnapshot,
      { url: options.next ?? '/office' } as RouterStateSnapshot,
    ),
  );
  return { open, value: isObservable(result) ? await firstValueFrom(result) : result };
}

describe('unsavedChangesGuard', () => {
  it('lets an untouched form go without asking', async () => {
    const { open, value } = await run({ lost: null });
    expect(value).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])('asks, and an answer of %s leaves: %s', async (answer, leaves) => {
    const { open, value } = await run({ lost: 'what you’ve entered', answer });
    expect(value).toBe(leaves);
    expect(open.mock.calls[0][1].data).toMatchObject({
      message: 'What you’ve entered will be lost.',
      cancelLabel: 'Keep editing',
      confirmLabel: 'Leave',
    });
  });

  it.each([{ signedIn: false }, { next: '/office/forbidden' }])('never holds back %o', async (over) => {
    const { open, value } = await run({ lost: 'x', ...over });
    expect(value).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
});
