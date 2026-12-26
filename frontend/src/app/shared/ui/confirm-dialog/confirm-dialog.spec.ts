import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ConfirmDialog, ConfirmDialogData } from './confirm-dialog';

const data: ConfirmDialogData = {
  title: 'Cancel?',
  message: 'The seat is free again.',
  confirmLabel: 'Cancel booking',
};

describe('ConfirmDialog', () => {
  let ref: MatDialogRef<ConfirmDialog, boolean>;
  const closed = vi.fn();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  beforeEach(async () => {
    closed.mockReset();
    ref = TestBed.inject(MatDialog).open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data });
    ref.afterClosed().subscribe(closed);
    await settle();
  });
  afterEach(() => TestBed.inject(MatDialog).closeAll());

  const backdrop = () => document.querySelector<HTMLElement>('.cdk-overlay-backdrop');
  const host = () => document.querySelector('app-confirm-dialog');

  it('survives the second click of a double click, and takes no answer from it (Q3)', async () => {
    backdrop()?.click();
    await settle();
    expect(closed).not.toHaveBeenCalled();
    expect(host()?.classList).toContain('opening');
  });

  it('takes no pointer from the moment it is there, before any change detection', () => {
    const second = TestBed.inject(MatDialog).open(ConfirmDialog, { data });
    const hosts = document.querySelectorAll('app-confirm-dialog');
    expect(hosts[hosts.length - 1].classList).toContain('opening');
    second.close();
  });

  it('closes on a click beside it after that', async () => {
    await vi.waitFor(() => expect(host()?.classList).not.toContain('opening'));
    backdrop()?.click();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledExactlyOnceWith(undefined));
  });

  it('closes on Escape at any time', async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    await vi.waitFor(() => expect(closed).toHaveBeenCalledExactlyOnceWith(undefined));
  });
});
