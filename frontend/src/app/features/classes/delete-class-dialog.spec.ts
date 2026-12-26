import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ClassListStore } from './class-list-store';
import { DeleteClassDialog } from './delete-class-dialog';

const refused = (status: number, slug: string) =>
  new ApiError(status, { type: `https://example.test/problems/${slug}`, title: 'x', status });

async function setup(current: unknown = { hasHistory: false }) {
  const store = {
    read: vi.fn().mockImplementation(() => Promise.resolve(current)),
    delete: vi.fn().mockResolvedValue('deleted'),
  };
  const ref = { close: vi.fn(), afterClosed: () => of(undefined) };
  const notifier = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const auth = { refreshCsrfToken: vi.fn() };
  const data = { classId: 'k1', title: 'Pinch pots', removed: vi.fn(), stale: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: MatDialogRef, useValue: ref },
      { provide: ClassListStore, useValue: store },
      { provide: Notifier, useValue: notifier },
      { provide: AuthStore, useValue: auth },
    ],
  });
  const fixture = TestBed.createComponent(DeleteClassDialog);
  const element = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  await settle();
  const press = async () => {
    element.querySelector<HTMLButtonElement>('button.destructive')?.click();
    await settle();
  };
  const buttons = () => [...element.querySelectorAll('mat-dialog-actions button')].map((b) => b.textContent?.trim());
  return { fixture, element, store, ref, notifier, auth, data, press, buttons, settle };
}

describe('DeleteClassDialog', () => {
  it('asks "Delete Pinch pots?" once it knows nobody has booked, with "Keep class" first (AC-14.1)', async () => {
    const { element, buttons } = await setup();
    expect(element.textContent).toContain('Delete Pinch pots?');
    expect(element.textContent).toContain('Nobody has booked it, so nothing else is affected.');
    expect(buttons()).toEqual(['Keep class', 'Delete class']);
    expect(element.querySelector('[cdkfocusinitial]')?.textContent?.trim()).toBe('Keep class');
  });

  it('offers no delete for a class with history (AC-14.2)', async () => {
    const { element, buttons } = await setup({ hasHistory: true });
    expect(element.textContent).toContain('has had a booking or a waitlist entry, so it can’t be deleted.');
    expect(element.textContent).not.toContain('Nobody has booked it');
    expect(buttons()).toEqual(['Close']);
  });

  it('offers to cancel a class with history that has not started (AC-14.2)', async () => {
    const { element, buttons } = await setup({ hasHistory: true, status: 'SCHEDULED', started: false });
    expect(element.textContent).toContain('so it can’t be deleted. You can cancel it instead.');
    expect(buttons()).toEqual(['Keep class', 'Cancel class']);
    // D3: the safe answer carries the weight.
    const [keep, cancel] = element.querySelectorAll('mat-dialog-actions button');
    expect(keep.getAttribute('class')).toContain('mat-mdc-unelevated-button');
    expect(cancel.getAttribute('class')).toContain('mat-mdc-outlined-button');
  });

  it.each([[{ status: 'SCHEDULED', started: true }], [{ status: 'CANCELLED', started: false }]])(
    'offers no cancelling where there is none to do %#',
    async (over) => {
      const { element, buttons } = await setup({ hasHistory: true, ...over });
      expect(element.textContent).not.toContain('cancel it instead');
      expect(buttons()).toEqual(['Close']);
    },
  );

  it('does not say "not deleted" after a delete that was never answered', async () => {
    const { element, store, press } = await setup();
    store.delete.mockRejectedValueOnce(new UnconfirmedChange());
    await press();
    store.delete.mockRejectedValueOnce(refused(503, 'busy'));
    await press();
    expect(element.textContent).toContain('We’re not sure whether Pinch pots was deleted.');
    expect(element.textContent).not.toContain('was not deleted');
  });

  it('deletes once, then closes and removes the row', async () => {
    const { element, store, notifier, data, ref, press } = await setup();
    element.querySelector<HTMLButtonElement>('button.destructive')?.click();
    await press();
    expect(store.delete).toHaveBeenCalledTimes(1);
    expect(ref.close).toHaveBeenCalledWith('removed');
    // The page says it (SR-04), so the dialog shows no message of its own.
    expect(data.removed).toHaveBeenCalledWith('Pinch pots deleted.');
    expect(notifier.success).not.toHaveBeenCalled();
  });

  it('says so when it was already gone', async () => {
    const { store, notifier, data, press } = await setup();
    store.delete.mockResolvedValue('gone');
    await press();
    expect(data.removed).toHaveBeenCalledWith('Pinch pots had already been deleted.');
    expect(notifier.success).not.toHaveBeenCalled();
  });

  it('turns into a refusal when somebody booked meanwhile', async () => {
    const { element, store, buttons, press } = await setup();
    store.delete.mockRejectedValue(refused(422, 'class-has-history'));
    await press();
    expect(element.querySelector('app-error-summary')?.textContent).toContain('can’t be deleted');
    expect(buttons()).toEqual(['Close']);
  });

  it.each([
    [new UnconfirmedChange(), 'We couldn’t confirm whether Pinch pots was deleted.'],
    [refused(503, 'busy'), 'Pinch pots was not deleted. Try again.'],
    [refused(403, 'csrf-token'), 'Pinch pots was not deleted. Try again.'],
  ])('stays open and can be pressed again (%#)', async (error, text) => {
    const { element, store, data, ref, press } = await setup();
    store.delete.mockRejectedValueOnce(error);
    await press();
    expect(element.querySelector('app-error-summary')?.textContent).toContain(text);
    expect(ref.close).not.toHaveBeenCalled();
    expect(data.stale).toHaveBeenCalledTimes(error instanceof UnconfirmedChange ? 1 : 0);
    await press();
    expect(store.delete).toHaveBeenCalledTimes(2);
  });

  it('reports the outcome even when closed while sending', async () => {
    const { fixture, element, store, notifier } = await setup();
    let fail = (): void => undefined;
    store.delete.mockReturnValue(new Promise((_, reject) => (fail = () => reject(new UnconfirmedChange()))));
    element.querySelector<HTMLButtonElement>('button.destructive')?.click();
    fixture.destroy();
    fail();
    await new Promise((resolve) => setTimeout(resolve));
    expect(notifier.error).toHaveBeenCalledWith(
      'We couldn’t confirm whether Pinch pots was deleted. Check the list before you try again.',
    );
  });

  it('can check again when the class could not be read', async () => {
    const { element, buttons, settle } = await setup(Promise.reject(refused(500, 'x')));
    expect(element.textContent).toContain('We couldn’t check Pinch pots. Nothing was deleted.');
    expect(buttons()).toEqual(['Keep class', 'Try again']);
    TestBed.inject(ClassListStore).read = vi.fn().mockResolvedValue({ hasHistory: false });
    element.querySelector<HTMLButtonElement>('mat-dialog-actions button:last-child')?.click();
    await settle();
    expect(buttons()).toEqual(['Keep class', 'Delete class']);
  });
});
