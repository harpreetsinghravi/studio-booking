import { LiveAnnouncer } from '@angular/cdk/a11y';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';
import type { CurrentUser } from '../../api/types.gen';
import { ActionsUnderWay } from '../../core/auth/actions-under-way';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { Notifier } from '../../core/notifications/notifier';
import { CancelClassDialog } from './cancel-class-dialog';
import { CancelClassStore } from './cancel-class-store';

const mira: CurrentUser = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
const jo: CurrentUser = { ...mira, id: 's2', name: 'Jo Park' };

const wheel = (over: object = {}) => ({
  title: 'Wheel throwing basics',
  startAt: '2027-01-12T23:30:00Z',
  confirmedCount: 8,
  waitingCount: 2,
  status: 'SCHEDULED',
  started: false,
  ...over,
});

const refused = (status: number, slug: string) =>
  new ApiError(status, status ? { type: `https://example.test/problems/${slug}`, title: 'x', status } : null);

describe('CancelClassDialog (SCR-13; US-31)', () => {
  async function setup(current: object | null = wheel(), unsure = false) {
    const store = {
      read: vi.fn().mockResolvedValue(current),
      cancel: vi.fn().mockResolvedValue({ cancelledBookings: 8, cancelledWaitlistEntries: 2 }),
      unsure: vi.fn().mockImplementation(() => unsure),
      remember: vi.fn().mockImplementation((_user: string, _id: string, value: boolean) => (unsure = value)),
    };
    const user = signal<CurrentUser | null>(mira);
    const auth = { user, refresh: vi.fn().mockResolvedValue(true), refreshCsrfToken: vi.fn() };
    const ref = {
      close: vi.fn(),
      afterClosed: () => of(undefined),
      keydownEvents: () => new Subject<KeyboardEvent>(),
      disableClose: false,
    };
    const notifier = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const router = { navigate: vi.fn().mockResolvedValue(true), url: '/office/classes/k1' };
    const data = { classId: 'k1', title: 'Wheel throwing basics', done: vi.fn(), stale: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: ref },
        { provide: CancelClassStore, useValue: store },
        { provide: Notifier, useValue: notifier },
        { provide: AuthStore, useValue: auth },
        { provide: Router, useValue: router },
      ],
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fixture = TestBed.createComponent(CancelClassDialog);
    const element = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let round = 0; round < 4; round++) {
        await vi.advanceTimersByTimeAsync(0);
        TestBed.tick();
      }
    };
    /** Past the moment in which a second click does nothing. */
    const later = async () => {
      await vi.advanceTimersByTimeAsync(600);
      await settle();
    };
    await settle();
    const confirm = () => element.querySelector<HTMLButtonElement>('button.destructive');
    const press = async () => {
      confirm()?.click();
      await settle();
    };
    const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
    const buttons = () => [...element.querySelectorAll('mat-dialog-actions button')].map((b) => b.textContent?.trim());
    return { fixture, element, store, auth, ref, notifier, router, data, confirm, press, later, settle, text, buttons };
  }

  afterEach(() => vi.useRealTimers());

  it('asks with the counts, the safe answer first and filled (AC-31.1)', async () => {
    const { element, text, buttons, confirm } = await setup();
    expect(element.querySelector('h2')?.textContent).toBe('Cancel Wheel throwing basics?');
    expect(text()).toContain('8 booked and 2 waiting people will be emailed.');
    expect(buttons()).toEqual(['Keep class', 'Cancel class']);
    expect(element.querySelector('[cdkfocusinitial]')?.textContent?.trim()).toBe('Keep class');
    expect(confirm()?.getAttribute('aria-describedby')).toBe('cancel-class-consequence');
  });

  it.each([
    [1, 0, '1 booked person will be emailed.'],
    [0, 2, '2 waiting people will be emailed.'],
    [0, 0, 'Nobody is booked or waiting, so nobody will be emailed.'],
  ])('words %i booked and %i waiting', async (confirmedCount, waitingCount, said) => {
    const { text } = await setup(wheel({ confirmedCount, waitingCount }));
    expect(text()).toContain(said);
  });

  it('is not answered by the second click of a double click', async () => {
    const { store, press, later } = await setup();
    await press();
    expect(store.cancel).not.toHaveBeenCalled();
    await later();
    await press();
    await press();
    expect(store.cancel).toHaveBeenCalledTimes(1);
  });

  // PD-51: one text for the whole app, so only the dialog's own "busy" text may be taken away.
  it('leaves what was announced meanwhile where it is', async () => {
    const { store, press, later, settle } = await setup();
    let finish: (done: object) => void = () => undefined;
    store.cancel.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await later();
    await press();
    void TestBed.inject(LiveAnnouncer).announce('Booking cancelled.');
    finish({ cancelledBookings: 8, cancelledWaitlistEntries: 2 });
    await settle();
    await vi.advanceTimersByTimeAsync(300);
    expect(document.querySelector('.cdk-live-announcer-element')?.textContent).toBe('Booking cancelled.');
  });

  it('counts the cancelling as under way until it is answered (SCR-17)', async () => {
    const { store, press, later } = await setup();
    const actions = TestBed.inject(ActionsUnderWay);
    let underWay = false;
    store.cancel.mockImplementation(async () => {
      underWay = actions.any;
      return { cancelledBookings: 8, cancelledWaitlistEntries: 2 };
    });
    await later();
    await press();
    expect([underWay, actions.any]).toEqual([true, false]);
  });

  it('says how many were emailed and closes', async () => {
    const { data, ref, press, later } = await setup();
    await later();
    await press();
    expect(ref.close).toHaveBeenCalledWith('done');
    expect(data.done).toHaveBeenCalledWith('Wheel throwing basics is cancelled. 10 people were emailed.', false);
  });

  it('asks again, and sends nothing, when the numbers have changed since the question', async () => {
    const { store, press, later, text } = await setup();
    store.read.mockResolvedValue(wheel({ waitingCount: 3 }));
    await later();
    await press();
    expect(store.cancel).not.toHaveBeenCalled();
    expect(text()).toContain('The numbers changed. Before: 8 booked, 2 waiting.');
    expect(text()).toContain('8 booked and 3 waiting people will be emailed.');
    // The same double click must not answer the new question.
    await press();
    expect(store.cancel).not.toHaveBeenCalled();
    await later();
    await press();
    expect(store.cancel).toHaveBeenCalledTimes(1);
  });

  it('does not say the numbers changed when it is the time that did (D8)', async () => {
    const { store, press, later, text } = await setup();
    store.read.mockResolvedValue(wheel({ startAt: '2027-01-13T23:30:00Z' }));
    await later();
    await press();
    expect(text()).toContain('This has changed since you were asked.');
    expect(text()).not.toContain('The numbers changed');
  });

  // D7
  it.each([
    [8, 3, 'They lose their seats and waitlist places. This can’t be undone.'],
    [8, 1, 'They lose their seats and waitlist place. This can’t be undone.'],
    [8, 0, 'They lose their seats. This can’t be undone.'],
    [1, 0, 'They lose their seat. This can’t be undone.'],
    [0, 3, 'They lose their waitlist places. This can’t be undone.'],
    [0, 1, 'They lose their waitlist place. This can’t be undone.'],
    [0, 0, 'This can’t be undone.'],
  ])('says what %i booked and %i waiting lose', async (confirmedCount, waitingCount, said) => {
    const { element } = await setup(wheel({ confirmedCount, waitingCount }));
    expect(element.querySelector('#cancel-class-consequence p:last-child')?.textContent).toBe(said);
  });

  // D2: after a lost answer the class may be cancelled already; only what trying again does is said.
  it.each([
    [8, 3, 'cancels it and emails 8 booked and 3 waiting people.'],
    [8, 0, 'cancels it and emails 8 booked people.'],
    [1, 0, 'cancels it and emails 1 booked person.'],
    [0, 3, 'cancels it and emails 3 waiting people.'],
    [0, 1, 'cancels it and emails 1 waiting person.'],
    [0, 0, 'cancels it. Nobody is booked or waiting, so nobody is emailed.'],
  ])('after a lost answer with %i booked and %i waiting', async (confirmedCount, waitingCount, does) => {
    const { element, store, press, later, text } = await setup(wheel({ confirmedCount, waitingCount }));
    store.cancel.mockRejectedValueOnce(refused(0, 'x')).mockRejectedValueOnce(refused(503, 'busy'));
    const said = `If Wheel throwing basics wasn’t cancelled, trying again ${does}`;
    await later();
    for (let pressed = 0; pressed < 2; pressed++) {
      await press();
      expect(element.querySelectorAll('#cancel-class-consequence')).toHaveLength(1);
      expect(element.querySelector('#cancel-class-consequence')?.textContent?.trim()).toBe(said);
      expect(text()).not.toContain('will be emailed');
      expect(text()).not.toContain('can’t be undone');
    }
  });

  it('says only what trying again does when the dialog is opened again, unsure (D2)', async () => {
    const { element, text, buttons } = await setup(wheel(), true);
    expect(element.querySelector('[role="status"] #cancel-class-consequence')?.textContent).toContain(
      'If Wheel throwing basics wasn’t cancelled',
    );
    expect(text()).not.toContain('will be emailed');
    expect(buttons()).toEqual(['Close', 'Cancel class']);
  });

  it('says what trying again does with the numbers read back after the lost answer', async () => {
    const { store, press, later, text } = await setup();
    store.cancel.mockImplementationOnce(() => {
      store.read.mockResolvedValue(wheel({ waitingCount: 4 }));
      return Promise.reject(refused(0, 'x'));
    });
    await later();
    await press();
    expect(text()).toContain('trying again cancels it and emails 8 booked and 4 waiting people.');
  });

  it('refuses a class that has started (AC-31.3)', async () => {
    const { text, buttons } = await setup(wheel({ started: true }));
    expect(text()).toContain('Wheel throwing basics has started, so it can’t be cancelled.');
    expect(buttons()).toEqual(['Close']);
  });

  it('says so when the server finds it has started', async () => {
    const { store, press, later, text, buttons } = await setup();
    store.cancel.mockRejectedValue(refused(422, 'class-started'));
    await later();
    await press();
    expect(text()).toContain('has started, so it can’t be cancelled.');
    expect(buttons()).toEqual(['Close']);
  });

  it.each([
    [0, 'We lost the connection while cancelling.'],
    [500, 'Something went wrong while cancelling.'],
  ])('after a %i says it is not sure, also on the next press', async (status, what) => {
    const { store, data, press, later, text, buttons } = await setup();
    store.cancel.mockRejectedValueOnce(refused(status, 'x')).mockRejectedValueOnce(refused(503, 'busy'));
    await later();
    await press();
    expect(text()).toContain(`${what} We’re not sure whether Wheel throwing basics was cancelled.`);
    expect(buttons()).toEqual(['Close', 'Try again']);
    expect(data.stale).toHaveBeenCalled();
    await press();
    expect(text()).toContain('The booking system is busy.');
    expect(text()).toContain('We’re not sure whether');
    expect(text()).not.toContain('was not cancelled');
  });

  it('counts a lost answer as done when the class reads cancelled', async () => {
    const { store, data, press, later } = await setup();
    store.cancel.mockImplementation(() => {
      store.read.mockResolvedValue(wheel({ status: 'CANCELLED' }));
      return Promise.reject(refused(0, 'x'));
    });
    await later();
    await press();
    expect(data.done).toHaveBeenCalledWith(
      'Wheel throwing basics is cancelled. Anyone who was booked or waiting is emailed.',
      false,
    );
  });

  it('claims nothing when a colleague cancelled it first', async () => {
    const { store, data, press, later } = await setup();
    store.cancel.mockResolvedValue({ cancelledBookings: 0, cancelledWaitlistEntries: 0 });
    await later();
    await press();
    expect(data.done).toHaveBeenCalledWith('Wheel throwing basics is cancelled.', false);
  });

  it('tells the page that a class that is gone was deleted', async () => {
    const { data } = await setup(null);
    expect(data.done).toHaveBeenCalledWith('Wheel throwing basics has been deleted.', true);
  });

  it('sends nothing when another person has signed in meanwhile', async () => {
    const { store, auth, press, later, text, buttons } = await setup();
    auth.refresh.mockImplementation(() => {
      auth.user.set(jo);
      return Promise.resolve(true);
    });
    await later();
    await press();
    expect(store.cancel).not.toHaveBeenCalled();
    expect(text()).toContain('You’re now signed in as Jo Park. Nothing was cancelled.');
    expect(buttons()).toEqual(['Close']);
  });

  /** A promise the test lets go when it wants. */
  const held = <T>() => {
    let release!: (value: T) => void;
    let fail!: (reason: unknown) => void;
    const promise = new Promise<T>((resolve, reject) => ((release = resolve), (fail = reject)));
    return { promise, release, fail };
  };

  // R4: "Close" during the reads before sending is a step back.
  it.each(['the session', 'the class'])('sends nothing when it is closed while %s is read', async (which) => {
    const { fixture, store, auth, notifier, press, later, settle } = await setup();
    const read = held<unknown>();
    if (which === 'the session') auth.refresh.mockReturnValue(read.promise as Promise<boolean>);
    else store.read.mockReturnValue(read.promise);
    await later();
    await press();
    fixture.destroy();
    read.release(which === 'the session' ? true : wheel());
    await settle();
    expect(store.cancel).not.toHaveBeenCalled();
    expect(notifier.error).toHaveBeenCalledWith(
      'You closed the question, so nothing was sent. Wheel throwing basics was not cancelled.',
    );
  });

  // R5
  it('is headed by the name the class has now', async () => {
    const { element, store, press, later, data } = await setup(wheel({ title: 'Raku evening' }));
    expect(element.querySelector('h2')?.textContent).toBe('Cancel Raku evening?');
    store.read.mockResolvedValue(wheel({ title: 'Raku night' }));
    await later();
    await press();
    expect(element.querySelector('h2')?.textContent).toBe('Cancel Raku night?');
    await later();
    await press();
    expect(data.done).toHaveBeenCalledWith('Raku night is cancelled. 10 people were emailed.', false);
  });

  // R6: the button that goes while the class is read hands its focus on.
  it('keeps the focus in the dialog when "Try again" goes', async () => {
    const { element, store, settle } = await setup();
    document.body.append(element);
    store.read.mockRejectedValueOnce(new Error('down'));
    const dialog = TestBed.createComponent(CancelClassDialog);
    const host = dialog.nativeElement as HTMLElement;
    document.body.append(host);
    await settle();
    const retry = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Try again',
    ) as HTMLElement;
    retry.focus();
    store.read.mockReturnValue(new Promise(() => undefined));
    retry.click();
    await settle();
    expect(document.activeElement).toBe(host.querySelector('button.keep'));
    host.remove();
    element.remove();
  });

  it.each([false, true])(
    'says it is not sure when somebody else signs in while it is under way (closed: %s)',
    async (closed) => {
      const { fixture, store, auth, notifier, press, later, settle, text } = await setup();
      const sent = held<never>();
      store.cancel.mockReturnValue(sent.promise);
      await later();
      await press();
      if (closed) fixture.destroy();
      auth.user.set(jo);
      await settle();
      sent.fail(refused(503, 'busy'));
      await settle();
      const said = 'You’re now signed in as Jo Park. We’re not sure whether Wheel throwing basics was cancelled.';
      if (closed) expect(notifier.error).toHaveBeenCalledWith(said);
      else expect(text()).toContain(said);
    },
  );
});
