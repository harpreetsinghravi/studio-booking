import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import type { StaffClass } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { Notifier } from '../../core/notifications/notifier';
import { UnsavedWork } from '../../core/unsaved/unsaved-work';
import { CHANGES_SAVED, ClassFormPage } from './class-form-page';

const wheel: StaffClass = {
  id: 'k1',
  title: 'Wheel throwing basics',
  description: 'Centre a ball of clay, open it, pull up the walls.',
  startAt: '2027-01-12T23:30:00Z',
  startLocal: '2027-01-12T18:30',
  endAt: '2027-01-13T01:30:00Z',
  durationMinutes: 120,
  teacherId: 't1',
  teacherName: 'Mira Chen',
  capacity: 8,
  priceUsd: '45.00',
  status: 'SCHEDULED',
  confirmedCount: 0,
  waitingCount: 0,
  hasHistory: false,
  timeLocked: false,
  started: false,
  promotionCutoff: '2027-01-12T21:30:00Z',
  createdAt: '2027-01-01T00:00:00Z',
  updatedAt: '2027-01-01T00:00:00Z',
  version: 3,
};
const teachers = {
  content: [
    { id: 't1', name: 'Mira Chen', role: 'TEACHER' },
    { id: 't2', name: 'Olu Adeyemi', role: 'ADMIN' },
  ],
};
const STALE = 'Someone else changed this class while you were editing. Your changes aren’t saved yet.';
const OWN = 'Your earlier save did go through. Your later changes aren’t saved yet. Save again to keep them.';
const UPDATED = 'This class was updated while you were editing. Your changes aren’t saved yet.';
const problem = (status: number, slug: string, extra: object = {}) =>
  [
    { type: `https://example.test/problems/${slug}`, title: 'x', status, ...extra },
    { status, statusText: 'x' },
  ] as const;

@Component({ template: 'elsewhere' })
class Elsewhere {}

async function setup(url = '/office/classes/k1/edit') {
  const auth = {
    isAuthenticated: signal(true),
    user: signal<{ id: string } | null>({ id: 'u1' }),
    refreshCsrfToken: vi.fn(),
  };
  const notifier = { success: vi.fn(), error: vi.fn(), announce: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideHeyApiClient(client),
      provideRouter([
        { path: 'office/classes/new', component: ClassFormPage },
        { path: 'office/classes/:id/edit', component: ClassFormPage },
        { path: 'office/classes/:id', component: Elsewhere },
        { path: 'office/classes', component: Elsewhere },
        { path: 'elsewhere', component: Elsewhere },
      ]),
      { provide: Notifier, useValue: notifier },
      { provide: AuthStore, useValue: auth },
    ],
  });
  const harness = await RouterTestingHarness.create();
  const root = harness.fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const http = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  const page = await harness.navigateByUrl(url, ClassFormPage);

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const request = async (method: string, path: string): Promise<TestRequest> => {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= http.match((r) => r.method === method && r.url.split('?')[0].endsWith(path))[0];
      expect(found, `${method} ${path}`).toBeDefined();
    });
    return found as TestRequest;
  };
  const answerClass = async (item: StaffClass = wheel, etag = '"3"') => {
    (await request('GET', '/staff/classes/k1')).flush(item, { headers: { ETag: etag } });
    await settle();
  };
  const answerTeachers = async (body: object = teachers) => {
    (await request('GET', '/staff/teachers')).flush(body);
    await settle();
  };
  const control = (id: string) => root.querySelector(`#class-${id}`) as HTMLInputElement;
  const type = async (id: string, value: string) => {
    control(id).value = value;
    control(id).dispatchEvent(new Event('input'));
    control(id).dispatchEvent(new Event('change'));
    await settle();
  };
  const save = async () => {
    root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await settle();
  };
  const summary = () =>
    [...root.querySelectorAll('app-error-summary li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
  return {
    harness,
    root,
    http,
    router,
    page,
    notifier,
    auth,
    settle,
    request,
    answerClass,
    answerTeachers,
    control,
    type,
    save,
    summary,
  };
}

async function open(item: StaffClass = wheel) {
  const context = await setup();
  await context.answerClass(item);
  await context.answerTeachers();
  return context;
}

describe('ClassFormPage (SCR-12, edit)', () => {
  afterEach(() => document.body.replaceChildren());

  it('shows a loading state until the class has arrived', async () => {
    const { root, answerClass, answerTeachers } = await setup();
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('.skeleton[aria-hidden="true"]')).not.toBeNull();
    await answerClass();
    await answerTeachers();
    expect(root.querySelector('form')).not.toBeNull();
  });

  it('fills the form with the class and counts nothing as unsaved', async () => {
    const { root, control, page } = await open();
    expect(root.querySelector('h1')?.textContent).toBe('Edit class');
    expect(control('title').value).toBe('Wheel throwing basics');
    expect(control('date').value).toBe('2027-01-12');
    expect(control('time').value).toBe('18:30');
    expect(control('duration').value).toBe('120');
    expect(control('teacher').value).toBe('t1');
    expect(control('price').value).toBe('45');
    expect(root.textContent).toContain('Changes are not emailed to people who have booked.');
    expect(page.unsavedChanges()).toBeNull();
  });

  it.each([404, 400])('says the class does not exist on %i', async (status) => {
    const { root, request, settle } = await setup();
    (await request('GET', '/staff/classes/k1')).flush(...problem(status, 'not-found'));
    await settle();
    expect(root.textContent).toContain('This class doesn’t exist, or it has been deleted.');
  });

  it('offers to try again when the class cannot be loaded', async () => {
    const { root, request, settle, answerClass, answerTeachers } = await setup();
    await answerTeachers();
    (await request('GET', '/staff/classes/k1')).flush(...problem(500, 'internal-error'));
    await settle();
    root.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    await answerClass();
    expect(root.querySelector('form')).not.toBeNull();
  });

  it('sends the changes against the version that was read, and goes to the list (AC-12.2)', async () => {
    const { type, save, request, settle, router, notifier } = await open();
    await type('time', '11:00');
    await type('duration', '180');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    expect(put.request.headers.get('If-Match')).toBe('"3"');
    expect(put.request.body).toMatchObject({ startLocal: '2027-01-12T11:00', durationMinutes: 180 });
    put.flush(wheel);
    await settle();
    expect(notifier.success).toHaveBeenCalledWith(CHANGES_SAVED);
    expect(router.url).toBe('/office/classes/k1');
  });

  it('locks date, start time and length when people are booked, with the reason (AC-12.3)', async () => {
    const { root, control, type, save, request } = await open({ ...wheel, timeLocked: true, confirmedCount: 1 });
    expect(['date', 'time', 'duration'].map((id) => control(id).disabled)).toEqual([true, true, true]);
    expect(control('title').disabled).toBe(false);
    expect(root.querySelector('#time-lock')?.textContent).toContain(
      'People are booked or waiting on this class. To change the time, cancel the class and create a new one.',
    );
    expect(root.querySelector('#time-lock a')?.getAttribute('href')).toBe('/office/classes/k1');
    expect(control('date').getAttribute('aria-describedby')).toContain('time-lock');
    await type('title', 'Wheel throwing');
    await save();
    // The locked values go as they were.
    expect((await request('PUT', '/staff/classes/k1')).request.body).toMatchObject({
      startLocal: '2027-01-12T18:30',
      durationMinutes: 120,
    });
  });

  it('puts the time back when someone booked while it was being changed (AC-12.3)', async () => {
    const { control, type, save, request, settle, summary } = await open();
    await type('title', 'Wheel throwing');
    await type('time', '11:00');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(
      ...problem(422, 'time-locked', {
        detail: 'People are booked on this class. Cancel it and create a new one to change the time.',
      }),
    );
    await settle();
    expect(summary()[0]).toContain('Cancel it and create a new one to change the time.');
    expect(control('time').value).toBe('18:30');
    expect(control('time').disabled).toBe(true);
    expect(control('title').value).toBe('Wheel throwing');
  });

  it.each([
    [{ ...wheel, started: true }, 'This class has started and can’t be edited.'],
    [{ ...wheel, status: 'CANCELLED' as const }, 'This class has been cancelled and can’t be edited.'],
  ])('is read-only for a class that can no longer change (AC-12.4) %#', async (item, reason) => {
    const { root, control, page } = await open(item);
    expect(root.textContent).toContain(reason);
    expect(control('title').disabled).toBe(true);
    expect(root.querySelector('button[type="submit"]')).toBeNull();
    expect(page.unsavedChanges()).toBeNull();
  });

  it('turns read-only, showing the class as it is, when it started meanwhile (AC-12.4)', async () => {
    const { control, type, save, request, settle, summary } = await open();
    await type('title', 'Too late');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(422, 'class-started'));
    (await request('GET', '/staff/classes/k1')).flush({ ...wheel, started: true });
    await settle();
    expect(summary()).toEqual(['This class has started and can’t be edited. Your changes were not saved.']);
    expect(control('title').value).toBe('Wheel throwing basics');
    expect(control('title').disabled).toBe(true);
  });

  it('shows the lowest capacity allowed at the field (AC-30.2)', async () => {
    const { root, type, save, request, settle, summary } = await open();
    await type('capacity', '2');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(422, 'capacity-below-booked', { lowestAllowed: 8 }));
    await settle();
    expect(summary()).toEqual(['Capacity: 8 people are booked. Lowest allowed: 8']);
    expect(root.textContent).toContain('Error: 8 people are booked. Lowest allowed: 8');
    expect(root.querySelector('#class-capacity')?.getAttribute('aria-invalid')).toBe('true');
  });

  // AC-30.1: the counts of the save's own answer, and no claim about who moved up (seats are also booked meanwhile).
  it('says the counts after raising the capacity, from the save’s own answer', async () => {
    const { type, save, request, settle, notifier, http } = await open();
    await type('capacity', '10');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    expect(http.match(() => true)).toHaveLength(0); // nothing is read before the save
    put.flush({ ...wheel, capacity: 10, confirmedCount: 10, waitingCount: 1 });
    await settle();
    expect(notifier.info).toHaveBeenCalledWith('Capacity saved. 10 booked, 1 waiting.');
  });

  it('names the class in that notice when the page has been left', async () => {
    const { type, save, request, settle, notifier, harness } = await open();
    await type('capacity', '10');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    harness.fixture.destroy();
    put.flush({ ...wheel, capacity: 10, confirmedCount: 10, waitingCount: 0 });
    await settle();
    expect(notifier.info).toHaveBeenCalledWith('Capacity of Wheel throwing basics saved. 10 booked, 0 waiting.');
  });

  // R1: a later refusal is not the word on an earlier save that got no answer.
  it.each([
    ['class-started', { started: true }, 'This class has started and can’t be edited.'],
    ['class-cancelled', { status: 'CANCELLED' }, 'This class has been cancelled and can’t be edited.'],
  ])('is not sure about an unanswered save when a later one is refused: %s', async (slug, now, reason) => {
    const { type, save, request, settle, summary } = await open();
    await type('title', 'Title A');
    await save();
    (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
    (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
    await settle();
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(422, slug));
    (await request('GET', '/staff/classes/k1')).flush({ ...wheel, ...now });
    await settle();
    expect(summary()).toEqual([`${reason} We’re not sure whether your changes were saved.`]);
  });

  // R1: the other refusals that used to say the changes were not saved.
  it.each([
    [404, 'not-found', 'This class has been deleted. We’re not sure whether your changes were saved.'],
    [422, 'time-locked', 'We’re not sure whether your earlier save went through.'],
  ])('claims nothing on a %i %s after an unanswered save', async (status, slug, said) => {
    const { type, save, request, settle, summary } = await open();
    await type('title', 'Title A');
    await save();
    (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
    (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
    await settle();
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(status, slug));
    await settle();
    expect(summary()[0]).toContain(said);
    expect(summary()[0]).not.toContain('not saved');
  });

  it('claims nothing when the class turns out started on a stale save after an unanswered one', async () => {
    const { type, save, request, settle, summary } = await open();
    await type('title', 'Title A');
    await save();
    (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
    (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
    await settle();
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
    (await request('GET', '/staff/classes/k1')).flush({ ...wheel, started: true }, { headers: { ETag: '"4"' } });
    await settle();
    expect(summary()).toEqual([
      'This class has started and can’t be edited. We’re not sure whether your changes were saved.',
    ]);
  });

  it.each([
    [503, 'busy'],
    [400, 'bad-request'],
  ])('never says nothing was saved after an unanswered save, on a %i', async (status, slug) => {
    const { type, save, request, settle, summary } = await open();
    await type('title', 'Title A');
    await save();
    (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
    (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
    await settle();
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(status, slug));
    await settle();
    expect(summary()[0]).toContain('We couldn’t confirm whether your changes were saved.');
    expect(summary().join(' ')).not.toMatch(/Nothing was changed|weren’t saved/);
  });

  it('keeps what was typed after a stale save, takes in the other change, then saves over it', async () => {
    const { control, type, save, request, settle, summary, router } = await open();
    await type('title', 'My title');
    await type('capacity', '10');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
    (await request('GET', '/staff/classes/k1')).flush(
      { ...wheel, title: 'Their title', priceUsd: '50.00' },
      { headers: { ETag: '"4"' } },
    );
    await settle();
    expect(control('title').value).toBe('My title');
    expect(control('capacity').value).toBe('10');
    expect(control('price').value).toBe('50');
    // D (UX8): one line each, with their value, linked to its field.
    expect(summary()).toEqual([
      STALE,
      'Title: you both changed it. Theirs is “Their title”. Saving replaces it with yours.',
      'Price: now $50, their change.',
    ]);
    expect([...document.querySelectorAll('app-error-summary a')].map((a) => a.getAttribute('href'))).toEqual([
      '#class-title',
      '#class-price',
    ]);
    expect(router.url).toBe('/office/classes/k1/edit');

    await save();
    const again = await request('PUT', '/staff/classes/k1');
    expect(again.request.headers.get('If-Match')).toBe('"4"');
    expect(again.request.body).toMatchObject({ title: 'My title', priceUsd: '50.00', capacity: 10 });
  });

  it.each([
    [412, 'stale-version'],
    [0, 'x'],
    [503, 'x'],
  ])('counts a %i as saved when the class holds what was sent', async (status, slug) => {
    const { type, save, request, settle, notifier, router } = await open();
    await type('title', 'New title');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    if (status === 0) put.error(new ProgressEvent('error'));
    else put.flush(...problem(status, slug));
    (await request('GET', '/staff/classes/k1')).flush({ ...wheel, title: 'New title' });
    await settle();
    expect(notifier.success).toHaveBeenCalledWith(CHANGES_SAVED);
    expect(router.url).toBe('/office/classes/k1');
  });

  it.each([
    ['shows something else', 200],
    ['cannot be read', 500],
  ])('claims nothing after a lost answer when the class %s', async (_case, status) => {
    const { control, type, save, request, settle, summary, notifier } = await open();
    await type('title', 'New title');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(503, 'x'));
    const read = await request('GET', '/staff/classes/k1');
    if (status === 200) read.flush(wheel);
    else read.flush(...problem(status, 'x'));
    await settle();
    expect(summary()[0]).toContain('We couldn’t confirm whether your changes were saved.');
    expect(control('title').value).toBe('New title');
    expect(notifier.success).not.toHaveBeenCalled();
  });

  describe('a 412 after a save that was never answered (R-2)', () => {
    /** Saves "Title A", loses the answer and the read-back, then edits the description and saves again. */
    async function lostThenSavedAgain(latest: StaffClass) {
      const context = await open();
      const { type, save, request, settle } = context;
      await type('title', 'Title A');
      await save();
      (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
      (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
      await settle();
      await type('description', 'A new description of the class.');
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
      (await request('GET', '/staff/classes/k1')).flush(latest, { headers: { ETag: '"4"' } });
      await settle();
      return context;
    }

    it('says the earlier save went through, names nobody else and keeps every entry', async () => {
      const { control, summary, save, request } = await lostThenSavedAgain({ ...wheel, title: 'Title A' });
      expect(summary()).toEqual([OWN]);
      expect(control('description').value).toBe('A new description of the class.');
      await save();
      const again = await request('PUT', '/staff/classes/k1');
      expect(again.request.headers.get('If-Match')).toBe('"4"');
    });

    it('keeps the old title when it was typed back', async () => {
      const context = await open();
      const { type, save, request, settle, control, summary } = context;
      await type('title', 'Title A');
      await save();
      (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
      (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
      await settle();
      await type('title', wheel.title);
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
      (await request('GET', '/staff/classes/k1')).flush({ ...wheel, title: 'Title A' }, { headers: { ETag: '"4"' } });
      await settle();
      expect(summary()).toEqual([
        OWN,
        'Title: now “Title A”, as you sent earlier. Saving replaces it with what the form shows.',
      ]);
      expect(control('title').value).toBe(wheel.title);
    });

    // OI-G5: their change to another field must not turn the lost save into theirs.
    it('keeps the old title when someone else changed the capacity meanwhile', async () => {
      const { type, save, request, settle, control, summary } = await open();
      await type('title', 'A title');
      await save();
      (await request('PUT', '/staff/classes/k1')).error(new ProgressEvent('error'));
      (await request('GET', '/staff/classes/k1')).error(new ProgressEvent('error'));
      await settle();
      await type('title', wheel.title);
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
      (await request('GET', '/staff/classes/k1')).flush(
        { ...wheel, title: 'A title', capacity: 12 },
        { headers: { ETag: '"4"' } },
      );
      await settle();
      expect(control('title').value).toBe(wheel.title);
      expect(control('capacity').value).toBe('12');
      expect(summary()).toEqual([
        STALE,
        'Capacity: now 12, their change.',
        'Title: now “A title”, as you sent earlier. Saving replaces it with what the form shows.',
      ]);
      await save();
      expect((await request('PUT', '/staff/classes/k1')).request.body).toMatchObject({
        title: wheel.title,
        capacity: 12,
      });
    });

    it('forgets the lost save once a 412 has been answered for', async () => {
      const { type, save, request, settle, summary } = await lostThenSavedAgain({ ...wheel, title: 'Title A' });
      await type('capacity', '9');
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
      // The class holds what the lost save had, which by now is what this page started from.
      (await request('GET', '/staff/classes/k1')).flush({ ...wheel, title: 'Title A' }, { headers: { ETag: '"5"' } });
      await settle();
      expect(summary()).toEqual([UPDATED]);
    });

    it('does not count a save that was refused as one that may have happened', async () => {
      const { type, save, request, settle, summary } = await open();
      await type('title', 'Title A');
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(503, 'busy'));
      await settle();
      await type('capacity', '9');
      await save();
      (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
      (await request('GET', '/staff/classes/k1')).flush({ ...wheel, title: 'Title A' }, { headers: { ETag: '"4"' } });
      await settle();
      expect(summary()[0]).toBe(STALE);
    });
  });

  // R-3.
  it('says the time was put back when a stale class is by now time-locked', async () => {
    const { control, type, save, request, settle, summary } = await open();
    await type('time', '11:00');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(412, 'stale-version'));
    (await request('GET', '/staff/classes/k1')).flush(
      { ...wheel, startLocal: '2027-01-12T19:00', startAt: '2027-01-13T00:00:00Z', timeLocked: true },
      { headers: { ETag: '"4"' } },
    );
    await settle();
    expect(control('time').value).toBe('19:00');
    expect(summary()).toContain('The time and length were put back.');
    expect(summary().join(' ')).not.toContain('you both changed');
  });

  // R-4: kept entries are never shown as the class.
  it.each([
    [{ started: true }, 'This class has started and can’t be edited. Your changes were not saved.'],
    [
      { status: 'CANCELLED' as const },
      'This class has been cancelled and can’t be edited. Your changes were not saved.',
    ],
  ])('shows the class as it is when it closed while signed out %#', async (change, message) => {
    const first = await open();
    await first.type('title', 'Never saved');
    first.auth.isAuthenticated.set(false);
    await first.router.navigateByUrl('/elsewhere');
    first.auth.isAuthenticated.set(true);
    await first.harness.navigateByUrl('/office/classes/k1/edit', ClassFormPage);
    await first.answerClass({ ...wheel, ...change });
    expect(first.control('title').value).toBe(wheel.title);
    expect(first.summary()).toEqual([message]);
    // UX3: nothing to edit, so nothing that helps with editing.
    expect(first.root.querySelector('h1')?.textContent).toBe('Class details');
    await vi.waitFor(() => expect(document.title).toMatch(/^Class details \| .* back office$/));
    expect(first.root.querySelector('.hint')).toBeNull();
    expect(first.control('title').getAttribute('aria-describedby')).toBeFalsy();
  });

  // UX7: the reason is under the page heading, before the form.
  it('puts the time-lock notice above the form', async () => {
    const { root } = await open({ ...wheel, timeLocked: true });
    const notice = root.querySelector('#time-lock') as Element;
    expect(notice.closest('form')).toBeNull();
  });

  // E-06.
  it('gives no form hint where there is no form', async () => {
    const { root, request, settle } = await setup();
    (await request('GET', '/staff/classes/k1')).flush(...problem(404, 'not-found'));
    await settle();
    expect(root.textContent).not.toContain('All fields are required');
  });

  // E-04.
  it('drops a chosen teacher who has left, and asks for one', async () => {
    const { type, save, request, settle, control, summary } = await open();
    await type('teacher', 't2');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(
      ...problem(400, 'validation', {
        errors: [{ field: 'teacherId', code: 'inactive', message: 'Choose an active staff member' }],
      }),
    );
    (await request('GET', '/staff/teachers')).flush({ content: [teachers.content[0]] });
    await settle();
    const select = control('teacher') as unknown as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent?.trim())).toEqual(['Choose a teacher', 'Mira Chen']);
    expect(select.value).toBe('');
    expect(select.selectedIndex).toBe(0);
    expect(summary()).toEqual(['Choose a teacher']);
  });

  it('says nothing was saved when the class was busy, and neither reads nor sends again by itself', async () => {
    const { control, type, save, request, settle, summary, http } = await open();
    await type('title', 'New title');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    // The button stays busy for as long as the server takes (about 9 s before it gives up).
    expect(control('title').closest('form')?.textContent).toContain('Saving…');
    put.flush(...problem(503, 'busy'));
    await settle();
    expect(summary()[0]).toContain('your changes weren’t saved');
    http.expectNone((r) => r.url.includes('/staff/classes/k1'));
  });

  it('says the class is gone when it was deleted meanwhile', async () => {
    const { root, type, save, request, settle, summary } = await open();
    await type('title', 'New title');
    await save();
    (await request('PUT', '/staff/classes/k1')).flush(...problem(404, 'not-found'));
    await settle();
    expect(summary()[0]).toContain('This class has been deleted. Your changes were not saved.');
    expect(root.querySelector('app-error-summary a[href="/office/classes"]')).not.toBeNull();
  });

  it.each([
    ['saved', (put: TestRequest) => put.flush(wheel), 'success', 'Changes to Wheel throwing basics saved.'],
    [
      'refused',
      (put: TestRequest) => put.flush(...problem(422, 'class-started')),
      'error',
      'Your changes to Wheel throwing basics were not saved.',
    ],
  ] as const)('leaves the next page alone when the answer is %s after leaving', async (_case, answer, kind, text) => {
    const { type, save, request, settle, router, notifier, http } = await open();
    await type('title', 'New title');
    await save();
    const put = await request('PUT', '/staff/classes/k1');
    await router.navigateByUrl('/elsewhere');
    answer(put);
    await settle();
    expect(router.url).toBe('/elsewhere');
    expect(notifier[kind]).toHaveBeenCalledWith(text);
    http.expectNone((r) => r.method === 'GET' && r.url.includes('/staff/classes/k1'));
  });

  it('shows a departed teacher as such and asks for another', async () => {
    const context = await setup();
    await context.answerClass({ ...wheel, teacherId: 't9', teacherName: 'Jo Park' });
    await context.answerTeachers();
    const select = context.control('teacher') as unknown as HTMLSelectElement;
    expect(select.value).toBe('t9');
    expect(select.selectedOptions[0].textContent).toContain('Jo Park (no longer on the team)');
    await context.save();
    expect(context.summary()).toEqual(['Choose a teacher who is still on the team']);
  });

  it('gives entries kept over a session end back to that form only, and forgets them then', async () => {
    const first = await open();
    await first.type('title', 'Unsaved');
    first.auth.isAuthenticated.set(false);
    await first.router.navigateByUrl('/elsewhere');
    first.auth.isAuthenticated.set(true);
    const work = TestBed.inject(UnsavedWork);

    // Another form of the same person leaves them where they are.
    await first.harness.navigateByUrl('/office/classes/new', ClassFormPage);
    expect(first.control('title').value).toBe('');

    await first.harness.navigateByUrl('/office/classes/k1/edit', ClassFormPage);
    await first.answerClass({ ...wheel, title: 'Changed since' }, '"4"');
    expect(first.control('title').value).toBe('Unsaved');
    // Saving uses the version the entries were made against, so the other change is noticed.
    await first.save();
    expect((await first.request('PUT', '/staff/classes/k1')).request.headers.get('If-Match')).toBe('"3"');
    expect(work.take('u1')).toBeUndefined();
  });
});

describe('ClassFormPage (SCR-12, copy)', () => {
  afterEach(() => document.body.replaceChildren());

  async function copy() {
    const context = await setup('/office/classes/new?copyOf=k1');
    await context.answerClass();
    await context.answerTeachers();
    return context;
  }

  it('opens a new-class form with everything but the start (AC-13.1)', async () => {
    const { root, control, page } = await copy();
    expect(root.querySelector('h1')?.textContent).toBe('Create a class');
    expect(root.textContent).toContain('Copied from Wheel throwing basics.');
    expect(
      ['title', 'duration', 'teacher', 'capacity', 'price', 'date', 'time'].map((id) => control(id).value),
    ).toEqual(['Wheel throwing basics', '120', 't1', '8', '45', '', '']);
    expect(control('description').value).toBe(wheel.description);
    expect(page.unsavedChanges()).toBeNull();
  });

  it('saves nothing without a start (AC-13.2)', async () => {
    const { save, summary, http } = await copy();
    await save();
    expect(summary()).toEqual(['Enter a start date', 'Enter a start time']);
    http.expectNone((r) => r.method === 'POST');
  });

  it('creates a new class, not a change to the old one', async () => {
    const { type, save, request } = await copy();
    await type('date', '2027-02-02');
    await type('time', '18:30');
    await save();
    expect((await request('POST', '/staff/classes')).request.body).toMatchObject({
      title: 'Wheel throwing basics',
      startLocal: '2027-02-02T18:30',
    });
  });

  it('asks before the copy’s entries are lost', async () => {
    const { type, page } = await copy();
    await type('date', '2027-02-02');
    expect(page.unsavedChanges()).toBe('what you’ve entered for Wheel throwing basics');
  });
});
