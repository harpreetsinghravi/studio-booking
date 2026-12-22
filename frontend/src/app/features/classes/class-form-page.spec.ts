import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { ApiError } from '../../core/http/api-error';
import { UnconfirmedChange } from '../../core/http/outcome';
import { Notifier } from '../../core/notifications/notifier';
import { ClassEditorStore } from './class-editor-store';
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

async function render() {
  const store = {
    teachers: {
      hasValue: () => true,
      value: () => ({ content: [{ id: 't1', name: 'Mira Chen', role: 'TEACHER' }] }),
      isLoading: () => false,
      error: () => undefined,
      reload: vi.fn(),
    },
    create: vi.fn().mockResolvedValue('c1'),
  };
  const notifier = { success: vi.fn(), error: vi.fn(), announce: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: Notifier, useValue: notifier },
      { provide: AuthStore, useValue: { isAuthenticated: signal(true), refreshCsrfToken: vi.fn() } },
    ],
  });
  TestBed.overrideComponent(ClassFormPage, { set: { providers: [{ provide: ClassEditorStore, useValue: store }] } });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ClassFormPage);
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement, store, notifier, navigate };
}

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
    expect(navigate).toHaveBeenCalledWith(['/classes', 'c1']);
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
    expect(summary(element)).toEqual([message]);
    const time = element.querySelector('#class-time') as HTMLElement;
    expect(time.closest('mat-form-field')?.querySelector('mat-error')?.textContent).toBe(`Error: ${message}`);

    await fill(fixture, [['class-date', '2027-03-15']]);
    await submit(fixture);
    expect(store.create).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new ApiError(503, null), 'We couldn’t save this class. Nothing was changed. Try again.'],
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

  it('previews the end and the cancel-by time of a start that exists', async () => {
    const { fixture, element } = await render();
    await fill(fixture, FILLED);
    expect(element.querySelector('.preview')?.textContent).toBe(
      'Ends Tue 12 Jan 2027, 8:30 PM EST. Customers can cancel online until Mon 11 Jan 2027, 6:30 PM EST.',
    );
    await fill(fixture, [
      ['class-date', '2027-11-07'],
      ['class-time', '01:30'],
    ]);
    expect(element.querySelector('.preview')).toBeNull();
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
