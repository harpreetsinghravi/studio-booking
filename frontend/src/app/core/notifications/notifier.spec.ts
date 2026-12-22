import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Notifier } from './notifier';

describe('Notifier', () => {
  const snackBar = { open: vi.fn() };
  const announcer = { announce: vi.fn().mockResolvedValue(undefined) };
  let notifier: Notifier;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: MatSnackBar, useValue: snackBar },
        { provide: LiveAnnouncer, useValue: announcer },
      ],
    });
    notifier = TestBed.inject(Notifier);
  });

  it('shows successes politely for 5 seconds', async () => {
    notifier.success('Grace added');
    await vi.waitFor(() =>
      expect(snackBar.open).toHaveBeenCalledWith('Grace added', 'Dismiss', { duration: 5000, politeness: 'polite' }),
    );
  });

  it('shows errors assertively for longer', async () => {
    notifier.error('Can’t reach the server');
    await vi.waitFor(() =>
      expect(snackBar.open).toHaveBeenCalledWith('Can’t reach the server', 'Dismiss', {
        duration: 10000,
        politeness: 'assertive',
      }),
    );
  });

  it('announces status changes to screen readers', () => {
    notifier.announce('3 users found');
    expect(announcer.announce).toHaveBeenCalledWith('3 users found', 'polite');
  });
});
