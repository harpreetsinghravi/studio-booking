import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { Notifier } from './notifier';

describe('Notifier', () => {
  const snackBar = { open: vi.fn(() => ({ afterOpened: () => of(undefined) })) };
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

  it('keeps a message to act on up for 10 seconds, politely', async () => {
    notifier.info('Grace already has an invitation');
    await vi.waitFor(() =>
      expect(snackBar.open).toHaveBeenCalledWith('Grace already has an invitation', 'Dismiss', {
        duration: 10000,
        politeness: 'polite',
      }),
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

  it('scrolls the focused control clear of the message', async () => {
    const button = document.body.appendChild(document.createElement('button'));
    button.scrollIntoView = vi.fn();
    button.focus();
    notifier.success('Saved');
    await vi.waitFor(() => expect(button.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }));
    button.remove();
  });

  it('announces status changes to screen readers', () => {
    notifier.announce('3 users found');
    expect(announcer.announce).toHaveBeenCalledWith('3 users found', 'polite');
  });
});
