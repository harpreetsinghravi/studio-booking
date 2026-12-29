import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { form, required } from '@angular/forms/signals';
import { injectFormSubmit } from './form-submit';

describe('injectFormSubmit', () => {
  // The real announcer's element outlives its test, and only one is looked at.
  afterEach(() => document.querySelectorAll('.cdk-live-announcer-element').forEach((element) => element.remove()));

  function setup() {
    const live = document.createElement('div');
    live.className = 'cdk-live-announcer-element';
    document.body.prepend(live);
    onTestFinished(() => live.remove());
    const announce = async (message: string) => void (live.textContent = message);
    const announcer = { announce: vi.fn(announce), clear: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: LiveAnnouncer, useValue: announcer }] });
    return TestBed.runInInjectionContext(() => {
      const model = signal({ name: 'Grace' });
      const fields = form(model, (path) => required(path.name, { message: 'Enter a name' }));
      return { announcer, model, fields, submit: injectFormSubmit() };
    });
  }

  it('sends again after a failure that names no field', async () => {
    const { model, fields, submit } = setup();
    const action = vi.fn(async () => ({ kind: 'server', message: 'Try again' }));
    await expect(submit(model, fields, 'Saving…', action)).resolves.toBe(false);
    await expect(submit(model, fields, 'Saving…', action)).resolves.toBe(false);
    expect(action).toHaveBeenCalledTimes(2);
  });

  // The real announcer: it has one text for the whole app and writes it 100 ms late.
  it.each([
    ['keeps a result announced while it was busy', 'Changes saved', 'Changes saved'],
    ['removes its own busy text', null, ''],
  ])('%s, however fast the answer comes', async (_case, result, left) => {
    TestBed.configureTestingModule({});
    const { model, fields, submit, announcer } = TestBed.runInInjectionContext(() => {
      const model = signal({ name: 'Grace' });
      return { model, fields: form(model), submit: injectFormSubmit(), announcer: inject(LiveAnnouncer) };
    });
    await submit(model, fields, 'Saving…', async () => {
      if (result) void announcer.announce(result, 'polite');
      return undefined;
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(document.querySelector('.cdk-live-announcer-element')?.textContent).toBe(left);
  });

  it('announces the busy state and removes it once the request has settled', async () => {
    const { announcer, model, fields, submit } = setup();
    await submit(model, fields, 'Saving…', async () => undefined);
    await Promise.resolve();
    expect(announcer.announce).toHaveBeenCalledWith('Saving…', 'polite');
    expect(announcer.clear).toHaveBeenCalled();
  });
});
