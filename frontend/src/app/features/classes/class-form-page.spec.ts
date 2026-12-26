import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { UnsavedWork } from '../../core/unsaved/unsaved-work';
import { ClassEditorStore, SimilarClass } from './class-editor-store';
import { toClassInput } from './class-form-model';
import { CLASS_CREATED, ClassFormPage } from './class-form-page';

const FILLED: [string, string][] = [
  ['class-title', 'Wheel throwing basics'],
  ['class-description', 'Centre a ball of clay, open it, pull up the walls.'],
  ['class-teacher', 't1'],
  ['class-date', '2027-01-12'],
  ['class-time', '18:30'],
  ['class-duration', '120'],
  ['class-capacity', '8'],
  ['class-price', '45'],
];

const render = (userId = 'u1') => renderWith(undefined, userId);

async function renderWith(work: UnsavedWork | undefined, userId: string) {
  const auth = {
    isAuthenticated: signal(true),
    user: signal<{ id: string } | null>({ id: userId }),
    refreshCsrfToken: vi.fn(),
  };
  const store = {
    teachers: {
      hasValue: () => true,
      value: () => ({ content: [{ id: 't1', name: 'Mira Chen', role: 'TEACHER' }] }),
      isLoading: () => false,
      error: () => undefined,
      reload: vi.fn(),
    },
    create: vi.fn().mockResolvedValue('c1'),
    attempts: { unanswered: new Map(), found: new Map() },
    resume: vi.fn(),
  };
  const notifier = { success: vi.fn(), error: vi.fn(), announce: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: Notifier, useValue: notifier },
      { provide: AuthStore, useValue: auth },
      ...(work ? [{ provide: UnsavedWork, useValue: work }] : []),
    ],
  });
  TestBed.overrideComponent(ClassFormPage, { set: { providers: [{ provide: ClassEditorStore, useValue: store }] } });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ClassFormPage);
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement, store, notifier, navigate, auth };
}

const TOO_LATE = 'This class starts in less than 24 hours, so this booking can’t be cancelled online.';

async function fill(fixture: ComponentFixture<ClassFormPage>, values: [string, string][]) {
  for (const [id, value] of values) {
    const control = (fixture.nativeElement as HTMLElement).querySelector(`#${id}`) as HTMLInputElement;
    control.value = value;
    control.dispatchEvent(new Event('input'));
    control.dispatchEvent(new Event('change'));
  }
  await fixture.whenStable();
}

async function submit(fixture: ComponentFixture<ClassFormPage>) {
  (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

const summary = (element: HTMLElement) =>
  [...element.querySelectorAll('app-error-summary li')].map((li) => li.textContent?.trim());

describe('ClassFormPage (SCR-12, create)', () => {
  afterEach(() => document.body.replaceChildren());

  it('creates the class and opens its page (AC-08.1)', async () => {
    const { fixture, store, notifier, navigate } = await render();
    await fill(fixture, FILLED);
    await submit(fixture);
    expect(store.create).toHaveBeenCalledWith(
      {
        title: 'Wheel throwing basics',
        description: 'Centre a ball of clay, open it, pull up the walls.',
        startLocal: '2027-01-12T18:30',
        durationMinutes: 120,
        teacherId: 't1',
        capacity: 8,
        priceUsd: '45.00',
      },
      'Mira Chen',
    );
    expect(notifier.success).toHaveBeenCalledWith(CLASS_CREATED);
    expect(navigate).toHaveBeenCalledWith(['/office/classes', 'c1']);
    expect(fixture.componentInstance.unsavedChanges()).toBeNull();
  });

  it('shows the allowed range on each field and sends nothing (AC-08.3)', async () => {
    const { fixture, element, store } = await render();
    await fill(fixture, [...FILLED, ['class-title', 'ab'], ['class-capacity', '31'], ['class-price', 'free']]);
    await submit(fixture);
    expect(summary(element)).toEqual([
      'Title must be 3 to 80 characters',
      'Capacity must be 1 to 30',
      'Enter a price like 45 or 45.50',
    ]);
    expect(store.create).not.toHaveBeenCalled();
    expect(document.activeElement?.tagName).toBe('APP-ERROR-SUMMARY');
  });

  it('lists every required field of an empty form; the price is optional', async () => {
    const { fixture, element } = await render();
    await submit(fixture);
    expect(summary(element)).toEqual([
      'Enter a title',
      'Enter a description',
      'Choose a teacher',
      'Enter a start date',
      'Enter a start time',
      'Choose how long the class is',
    ]);
  });

  it('shows the server’s reason at the start time and lifts it when the date changes (AC-08.7)', async () => {
    const { fixture, element, store } = await render();
    const message =
      'This time doesn’t exist on Sun 14 Mar 2027 because clocks go forward at 2:00 AM. Choose another time.';
    store.create.mockRejectedValueOnce(
      new ApiError(400, {
        type: '/validation',
        title: 'Invalid',
        status: 400,
        errors: [{ field: 'startLocal', code: 'nonexistent-local-time', message }],
      }),
    );
    await fill(fixture, [...FILLED, ['class-date', '2027-03-14'], ['class-time', '02:30']]);
    await submit(fixture);
    // In the list the reason names its field; under the field it stays as the server worded it.
    expect(summary(element)).toEqual([`Start time: ${message}`]);
    const time = element.querySelector('#class-time') as HTMLElement;
    expect(time.closest('mat-form-field')?.querySelector('mat-error')?.textContent).toBe(`Error: ${message}`);

    await fill(fixture, [['class-date', '2027-03-15']]);
    await submit(fixture);
    expect(store.create).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new ApiError(429, null), 'We couldn’t save this class. Nothing was changed. Try again.'],
    [new UnconfirmedChange(), 'We couldn’t confirm whether the class was saved.'],
  ])('says what happened and sends again on the next press (%o)', async (error, message) => {
    const { fixture, element, store } = await render();
    store.create.mockRejectedValue(error);
    await fill(fixture, FILLED);
    await submit(fixture);
    expect(summary(element)[0]).toContain(message);
    await submit(fixture);
    expect(store.create).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.unsavedChanges()).not.toBeNull();
  });

  // R1, R10: a refusal of a later request is not the word on an earlier one that got no answer.
  it('does not say nothing was saved while an earlier request is unanswered', async () => {
    const { fixture, element, store } = await render();
    store.attempts.unanswered.set('sent', {});
    store.create.mockRejectedValue(new ApiError(429, null));
    await fill(fixture, FILLED);
    await submit(fixture);
    expect(summary(element)[0]).toContain('We couldn’t confirm whether the class was saved.');
    expect(summary(element)[0]).not.toContain('Nothing was changed');
  });

  it('puts the link to the schedule inside the summary, in its sentence (D2a-4)', async () => {
    const { fixture, element, store } = await render();
    store.create.mockRejectedValue(new UnconfirmedChange());
    await fill(fixture, FILLED);
    await submit(fixture);
    expect(summary(element)[0]?.replace(/\s+/g, ' ')).toBe(
      'We couldn’t confirm whether the class was saved. Check the public schedule (opens in a new tab) before you try again.',
    );
    expect(element.querySelector('app-error-summary a[href="/"]')?.getAttribute('target')).toBe('_blank');
  });

  it('links to a like class after a lost answer instead of reporting success (R-3)', async () => {
    const { fixture, element, store, notifier, navigate } = await render();
    store.create.mockRejectedValue(new SimilarClass('c9'));
    await fill(fixture, FILLED);
    await submit(fixture);
    expect(summary(element)[0]).toContain('is already on the schedule');
    expect(element.querySelector('a[href="/classes/c9"]')?.textContent).toBe('See that class (opens in a new tab)');
    expect(notifier.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(['0002', '0027', '0202'])(
    'keeps working, and shows the server’s refusal, with the year %s (R-1)',
    async (year) => {
      const { fixture, element, store } = await render();
      const message = 'Choose a start time in the future';
      store.create.mockRejectedValueOnce(
        new ApiError(400, {
          type: '/validation',
          title: 'Invalid',
          status: 400,
          errors: [{ field: 'startLocal', code: 'start-in-past', message }],
        }),
      );
      await fill(fixture, [...FILLED, ['class-date', `${year}-01-12`]]);
      await submit(fixture);
      expect(summary(element)).toEqual([message]);
      const time = element.querySelector('#class-time') as HTMLElement;
      expect(time.closest('mat-form-field')?.querySelector('mat-error')?.textContent).toBe(`Error: ${message}`);
      expect(document.activeElement?.tagName).toBe('APP-ERROR-SUMMARY');
    },
  );

  it('keeps each hint under its error', async () => {
    const { fixture, element } = await render();
    await submit(fixture);
    const title = element.querySelector('#class-title') as HTMLInputElement;
    expect(element.querySelector('#class-title-hint')?.textContent).toBe(
      '3 to 80 characters. Shown on the public schedule.',
    );
    expect(title.getAttribute('aria-describedby')?.split(' ')).toContain('class-title-hint');
    expect(element.textContent).not.toContain('emailed');
  });

  it('names the class that leaving would lose', async () => {
    const { fixture } = await render();
    await fill(fixture, [['class-title', 'Pinch pots']]);
    expect(fixture.componentInstance.unsavedChanges()).toBe('what you’ve entered for Pinch pots');
    // Given up (signing out, or another person has signed in): nobody is asked about it any more.
    TestBed.inject(UnsavedWork).page?.discard();
    expect(fixture.componentInstance.unsavedChanges()).toBeNull();
  });

  it.each([
    ['u1', 'Pinch pots'],
    ['u2', ''],
  ])('after the session ended, gives the entries back to their owner only (E-04): %s', async (next, title) => {
    const first = await render('u1');
    await fill(first.fixture, [['class-title', 'Pinch pots']]);
    first.auth.isAuthenticated.set(false);
    first.fixture.destroy();
    const work = TestBed.inject(UnsavedWork);

    TestBed.resetTestingModule();
    const second = await renderWith(work, next);
    expect(second.element.querySelector<HTMLInputElement>('#class-title')?.value).toBe(title);
  });

  it('keeps nothing of a form that was left by choice (E-04)', async () => {
    const { fixture } = await render();
    await fill(fixture, [['class-title', 'Pinch pots']]);
    fixture.destroy();
    expect(TestBed.inject(UnsavedWork).take('u1')).toBeUndefined();
  });

  it.each([
    ['9999-12-31', 'Enter a start date and time'],
    ['0027-01-12', 'Choose a start time in the future'],
  ])('lists the server’s refusal of the date %s (E-01)', async (date, message) => {
    const { fixture, element, store } = await render();
    store.create.mockRejectedValueOnce(
      new ApiError(400, {
        type: '/validation',
        title: 'Invalid',
        status: 400,
        errors: [{ field: 'startLocal', code: 'range', message }],
      }),
    );
    await fill(fixture, [...FILLED, ['class-date', date], ['class-time', '23:00']]);
    await submit(fixture);
    expect(summary(element)).toEqual([message]);
    expect(element.querySelector('#class-time')?.getAttribute('aria-invalid')).toBe('true');
  });

  it.each([
    // Two hours ahead: too late to cancel online. A day ago: nothing to say about cancelling.
    ['2027-01-04T15:00:00Z', 'Ends Mon 4 Jan 2027, 2:00 PM EST. ' + TOO_LATE],
    ['2027-01-05T15:00:00Z', 'Ends Mon 4 Jan 2027, 2:00 PM EST.'],
  ])('never promises cancellation until a time that has passed (E-03), at %s', async (now, preview) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    try {
      const { fixture, element } = await render();
      await fill(fixture, [...FILLED, ['class-date', '2027-01-04'], ['class-time', '12:00']]);
      expect(element.querySelector('.preview')?.textContent?.replace(/\s+/g, ' ')).toBe(preview);
    } finally {
      vi.useRealTimers();
    }
  });

  it('previews the end and the cancel-by time of a start that exists', async () => {
    const { fixture, element } = await render();
    await fill(fixture, FILLED);
    expect(element.querySelector('.preview')?.textContent?.replace(/\s+/g, ' ')).toBe(
      'Ends Tue 12 Jan 2027, 8:30 PM EST. Customers can cancel online until Mon 11 Jan 2027, 6:30 PM EST.',
    );
    await fill(fixture, [
      ['class-date', '2027-11-07'],
      ['class-time', '01:30'],
    ]);
    expect(element.querySelector('.preview')).toBeNull();
  });
});

/** The page with its real store: what was sent has to outlive the page along with the entries. */
describe('ClassFormPage, an unanswered create and an ended session (N-2)', () => {
  afterEach(() => document.body.replaceChildren());

  async function open(work?: UnsavedWork) {
    const auth = { isAuthenticated: signal(true), user: signal({ id: 'u1' }), refreshCsrfToken: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(client),
        { provide: Notifier, useValue: { success: vi.fn(), error: vi.fn(), announce: vi.fn() } },
        { provide: AuthStore, useValue: auth },
        ...(work ? [{ provide: UnsavedWork, useValue: work }] : []),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const request = async (method: string, path: string) => {
      let found: TestRequest | undefined;
      await vi.waitFor(() => {
        TestBed.tick();
        found ??= http.match((r) => r.method === method && r.urlWithParams.split('?')[0].endsWith(path))[0];
        expect(found, `${method} ${path}`).toBeDefined();
      });
      return found as TestRequest;
    };
    const fixture = TestBed.createComponent(ClassFormPage);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    (await request('GET', '/staff/teachers')).flush({ content: [{ id: 't1', name: 'Mira Chen', role: 'TEACHER' }] });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const press = () => element.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    return { fixture, element, http, request, press, auth };
  }

  const listed = {
    id: 'c9',
    title: 'Wheel throwing basics',
    startLocal: '2027-01-12T18:30',
    teacherName: 'Mira Chen',
    durationMinutes: 120,
    capacity: 8,
  };

  it.each(['the answer was lost before it ended', 'the answer was still on its way when it ended'])(
    'looks for the class before sending it again: %s',
    async (when) => {
      const first = await open();
      await fill(first.fixture, FILLED);
      first.press();
      const sent = await first.request('POST', '/staff/classes');
      const lose = () => sent.flush('', { status: 503, statusText: 'Unavailable' });
      const early = when.includes('lost before');
      if (early) {
        lose();
        (await first.request('GET', '/api/v1/classes')).flush({ content: [], page: { totalPages: 0 } });
        await first.fixture.whenStable();
        await new Promise((resolve) => setTimeout(resolve));
      }
      first.auth.isAuthenticated.set(false);
      first.fixture.destroy();
      const work = TestBed.inject(UnsavedWork);
      TestBed.resetTestingModule();

      const second = await open(work);
      expect(second.element.querySelector<HTMLInputElement>('#class-title')?.value).toBe('Wheel throwing basics');
      second.press();
      (await second.request('GET', '/api/v1/classes')).flush({ content: [listed], page: { totalPages: 1 } });
      await vi.waitFor(() => {
        TestBed.tick();
        expect(second.element.querySelector('a[href="/classes/c9"]')).not.toBeNull();
      });
      expect(second.http.match((r) => r.method === 'POST')).toHaveLength(0);
    },
  );

  it('does not send again a class that was saved after the page had gone (F-3)', async () => {
    const first = await open();
    await fill(first.fixture, FILLED);
    first.press();
    const sent = await first.request('POST', '/staff/classes');
    first.auth.isAuthenticated.set(false);
    first.fixture.destroy();
    sent.flush({ id: 'c9' }, { status: 201, statusText: 'Created' });
    await new Promise((resolve) => setTimeout(resolve));
    const work = TestBed.inject(UnsavedWork);
    TestBed.resetTestingModule();

    const second = await open(work);
    second.press();
    (await second.request('GET', '/api/v1/classes')).flush({ content: [listed], page: { totalPages: 1 } });
    await vi.waitFor(() => {
      TestBed.tick();
      expect(second.element.querySelector('a[href="/classes/c9"]')?.textContent).toBe(
        'See that class (opens in a new tab)',
      );
    });
    expect(second.http.match((r) => r.method === 'POST')).toHaveLength(0);
  });
});

describe('toClassInput', () => {
  it('trims, drops an empty price and takes a dollar sign', () => {
    const model = {
      title: '  Tiles ',
      description: ' Glaze test tiles. ',
      start: { date: '2027-01-12', time: '18:30:00' },
      durationMinutes: '90',
      teacherId: 't1',
      capacity: ' 6 ',
      price: '',
    };
    expect(toClassInput(model)).toMatchObject({
      title: 'Tiles',
      startLocal: '2027-01-12T18:30',
      capacity: 6,
      priceUsd: null,
    });
    expect(toClassInput({ ...model, price: '$45.5' }).priceUsd).toBe('45.50');
  });
});
