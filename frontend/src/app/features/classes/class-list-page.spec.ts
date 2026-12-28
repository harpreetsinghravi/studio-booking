import { BreakpointObserver } from '@angular/cdk/layout';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import type { StaffClassListItem } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { Notifier } from '../../core/notifications/notifier';
import { ClassListPage } from './class-list-page';
import { ClassListPlace } from './class-list-place';

const item = (over: Partial<StaffClassListItem> = {}): StaffClassListItem => ({
  id: 'k1',
  title: 'Wheel throwing basics',
  startAt: '2027-01-12T23:30:00Z',
  startLocal: '2027-01-12T18:30',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  promotionCutoff: '2027-01-12T21:30:00Z',
  capacity: 8,
  confirmedCount: 8,
  waitingCount: 2,
  status: 'SCHEDULED',
  started: false,
  ...over,
});
const pageOf = (content: StaffClassListItem[], totalElements = content.length, number = 0) => ({
  content,
  page: { number, size: 10, totalElements, totalPages: Math.ceil(totalElements / 10) },
});

const queryOf = (url: string) => new URL(url, 'http://localhost').searchParams;

async function setup({ url = '/office/classes', handset = false } = {}) {
  const notifier = { success: vi.fn(), error: vi.fn(), announce: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideHeyApiClient(client),
      provideRouter([{ path: 'office/classes', component: ClassListPage }], withComponentInputBinding()),
      { provide: Notifier, useValue: notifier },
      { provide: AuthStore, useValue: { user: () => ({ id: 'u1' }) } },
      { provide: BreakpointObserver, useValue: { observe: () => of({ matches: handset }) } },
    ],
  });
  const harness = await RouterTestingHarness.create();
  const root = harness.fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const http = TestBed.inject(HttpTestingController);
  await harness.navigateByUrl(url, ClassListPage);

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const list = async (period: string, size = '10'): Promise<TestRequest> => {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= http.match((r) => {
        const query = queryOf(r.urlWithParams);
        return query.get('period') === period && query.get('size') === size;
      })[0];
      expect(found, `${period} ${size}`).toBeDefined();
    });
    return found as TestRequest;
  };
  const load = async (rows: StaffClassListItem[], other = 0, period = 'UPCOMING') => {
    (await list(period)).flush(pageOf(rows));
    (await list(period === 'UPCOMING' ? 'RECENT' : 'UPCOMING', '1')).flush(pageOf([], other));
    await settle();
  };
  const tabs = () => [...root.querySelectorAll('.tab')].map((a) => a.textContent?.trim());
  const menu = async (title: string) => {
    root.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${title}"]`)?.click();
    await settle();
    return [...document.querySelectorAll('[role="menuitem"]')].map((node) => node.textContent?.trim());
  };
  return { harness, root, http, notifier, settle, list, load, tabs, menu };
}

describe('ClassListPage (SCR-11)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-07T15:00:00Z') }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(MatDialog).closeAll();
    document.body.replaceChildren();
  });

  it('lists upcoming classes with bookings and waiting, and counts both tabs (AC-11.1)', async () => {
    const { root, load, tabs, notifier } = await setup();
    await load([item(), item({ id: 'k2', title: 'Pinch pots', confirmedCount: 0, waitingCount: 0 })], 4);
    expect(tabs()).toEqual(['Upcoming (2)', 'Last 30 days (4)']);
    const rows = [...root.querySelectorAll('tr[mat-row]')].map((row) => row.textContent?.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('8 / 8 booked');
    // SR-03: a screen reader is given words, not a slash.
    const booked = root.querySelector('tr[mat-row] .booked');
    expect(booked?.querySelector('[aria-hidden="true"]')?.textContent).toBe('8 / 8 booked');
    expect(booked?.querySelector('.visually-hidden')?.textContent).toBe('8 of 8 booked');
    expect(rows[0]).toContain('2 waiting');
    expect(rows[0]).toContain('Full');
    expect(rows[1]).toContain('Scheduled');
    expect(root.querySelector('a.title')?.getAttribute('href')).toBe('/office/classes/k1');
    expect(notifier.announce).toHaveBeenCalledWith('2 classes');
  });

  it('shows the last 30 days under their own tab, ended or cancelled', async () => {
    const { root, load, tabs } = await setup({ url: '/office/classes?period=recent' });
    await load(
      [
        item({ started: true, startAt: '2027-01-05T23:30:00Z' }),
        item({ id: 'k2', title: 'Glazing', status: 'CANCELLED', started: true }),
      ],
      3,
      'RECENT',
    );
    expect(tabs()).toEqual(['Upcoming (3)', 'Last 30 days (2)']);
    expect(root.querySelector('.tab[aria-current="page"]')?.textContent).toContain('Last 30 days');
    expect(root.textContent).toContain('Ended');
    expect(root.textContent).toContain('Cancelled');
  });

  it('says "Tomorrow" for the next day, with the date', async () => {
    const { root, load } = await setup();
    await load([item({ startAt: '2027-01-08T23:30:00Z' })]);
    const text = root.querySelector('tr[mat-row]')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Tomorrow, 6:30 PM EST');
    expect(text).toContain('Fri 8 Jan 2027');
  });

  it.each([
    [0, 'UPCOMING', '/office/classes', 'No classes yet'],
    [3, 'UPCOMING', '/office/classes', 'No upcoming classes'],
    [3, 'RECENT', '/office/classes?period=recent', 'No classes in the last 30 days'],
  ])('with %i in the other tab says why %s is empty (AC-11.3)', async (other, period, url, heading) => {
    const { root, load } = await setup({ url });
    await load([], other, period);
    expect(root.querySelector('app-empty-state h2')?.textContent).toBe(heading);
    expect(root.querySelector('app-empty-state a')?.getAttribute('href')).toBe('/office/classes/new');
  });

  it('offers to try again after a failed load', async () => {
    const { root, list, settle } = await setup();
    (await list('UPCOMING')).flush(null, { status: 500, statusText: 'x' });
    (await list('RECENT', '1')).flush(null, { status: 500, statusText: 'x' });
    await settle();
    root.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    expect(await list('UPCOMING')).toBeDefined();
  });

  it('asks for the next page', async () => {
    const { root, list, settle } = await setup();
    (await list('UPCOMING')).flush(pageOf([item()], 11));
    await settle();
    root.querySelector<HTMLButtonElement>('button.mat-mdc-paginator-navigation-next')?.click();
    await settle();
    expect(queryOf((await list('UPCOMING')).request.urlWithParams).get('page')).toBe('1');
  });

  it('offers edit and copy, and delete only where nobody is booked or waiting', async () => {
    const { load, menu } = await setup();
    await load([item({ confirmedCount: 0, waitingCount: 0 })]);
    expect(await menu('Wheel throwing basics')).toEqual(['Open roster', 'Edit', 'Copy', 'Cancel class', 'Delete']);
  });

  it.each([
    ['Full one', ['Open roster', 'Edit', 'Copy', 'Cancel class']],
    ['Started one', ['Open roster', 'Copy', 'Delete']],
  ])('offers %s only what applies', async (title, expected) => {
    const { load, menu } = await setup();
    await load([
      item({ id: 'k2', title: 'Full one' }),
      item({ id: 'k3', title: 'Started one', started: true, confirmedCount: 0, waitingCount: 0 }),
    ]);
    expect(await menu(title)).toEqual(expected);
  });

  it('shows cards on a handset', async () => {
    const { root, load } = await setup({ handset: true });
    await load([item()]);
    expect(root.querySelector('table')).toBeNull();
    // SR-01: each fact is a block of its own for a screen reader.
    const facts = [...(root.querySelector('.card') as Element).querySelectorAll('p')].map((p) => p.textContent?.trim());
    expect(facts.some((text) => text?.includes('8 of 8 booked') && text.endsWith(', 2 waiting'))).toBe(true);
  });

  // R-5/E-03: a calendar day, not 24 hours, across both clock changes.
  it.each([
    ['2027-03-14T04:30:00Z', '2027-03-14T14:00:00Z', '2027-03-15T14:00:00Z'],
    ['2027-11-07T04:30:00Z', '2027-11-08T15:00:00Z', '2027-11-09T15:00:00Z'],
  ])('says "Tomorrow" for the next calendar day at %s', async (now, tomorrow, after) => {
    vi.setSystemTime(new Date(now));
    const { root, load } = await setup();
    await load([item({ startAt: tomorrow }), item({ id: 'k2', startAt: after })]);
    const rows = [...root.querySelectorAll('tr[mat-row]')].map((row) => row.textContent ?? '');
    expect(rows[0]).toContain('Tomorrow');
    expect(rows[1]).not.toContain('Tomorrow');
  });

  it('marks full and ended classes with a filled circle and a tick, not a warning', async () => {
    const { root, load } = await setup();
    await load([item(), item({ id: 'k2', started: true, startAt: '2027-01-05T23:30:00Z' })]);
    const icons = [...root.querySelectorAll('tr[mat-row] app-status-chip mat-icon')];
    expect(icons.map((icon) => icon.getAttribute('data-mat-icon-name') ?? icon.getAttribute('fonticon'))).toEqual([
      'circle',
      'check',
    ]);
    expect(icons[0].classList).toContain('filled');
  });

  it('says what creating a class does when there are none', async () => {
    const { root, load } = await setup();
    await load([]);
    expect(root.querySelector('app-empty-state')?.textContent).toContain(
      'Create a class to put it on the public schedule.',
    );
  });

  const pageRows = (number: number) =>
    pageOf(
      Array.from({ length: 10 }, (_, i) => item({ id: `p${number}-${i}`, title: `Class ${number * 10 + i + 1}` })),
      27,
      number,
    );
  const press = (root: HTMLElement, direction: 'next' | 'previous') => {
    const button = root.querySelector<HTMLButtonElement>(`button.mat-mdc-paginator-navigation-${direction}`);
    button?.focus();
    button?.click();
  };

  // A-01.
  it('puts focus on the first class of the page that was asked for, and says which page it is', async () => {
    const { root, list, settle, notifier } = await setup();
    (await list('UPCOMING')).flush(pageRows(0));
    await settle();
    press(root, 'next');
    await settle();
    (await list('UPCOMING')).flush(pageRows(1));
    await settle();
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Class 11'));
    expect(notifier.announce).toHaveBeenLastCalledWith('Page 2 of 3: classes 11 to 20 of 27');

    press(root, 'previous');
    await settle();
    (await list('UPCOMING')).flush(pageRows(0));
    await settle();
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Class 1'));
    expect(notifier.announce).toHaveBeenLastCalledWith('Page 1 of 3: classes 1 to 10 of 27');
  });

  // R-8: the class that filled page 3 has started or been deleted meanwhile.
  it('goes to the last page, with focus and its position said, when the page asked for has just gone', async () => {
    const { root, list, settle, notifier } = await setup({ url: '/office/classes?page=2' });
    (await list('UPCOMING')).flush(pageRows(1));
    await settle();
    press(root, 'next');
    await settle();
    (await list('UPCOMING')).flush(pageOf([], 20, 2));
    await settle();
    (await list('UPCOMING')).flush({ ...pageRows(1), page: pageOf([], 20, 1).page });
    await settle();
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Class 11'));
    expect(notifier.announce).toHaveBeenCalledWith('Page 2 of 2: classes 11 to 20 of 20');
    expect(notifier.announce).not.toHaveBeenCalledWith(expect.stringContaining('Page 3'));
  });

  it('gives the heading focus when the page asked for cannot be loaded, and forgets the request then', async () => {
    const { root, list, settle, notifier } = await setup();
    (await list('UPCOMING')).flush(pageRows(0));
    await settle();
    press(root, 'next');
    await settle();
    (await list('UPCOMING')).flush(null, { status: 500, statusText: 'x' });
    await settle();
    await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    root.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    (await list('UPCOMING')).flush(pageRows(1));
    await settle();
    expect(document.activeElement?.tagName).toBe('H1');
    expect(notifier.announce).not.toHaveBeenCalledWith(expect.stringContaining('Page 2'));
  });

  // E-02.
  it('keeps the page in the address, and opens the page that the address names', async () => {
    const { root, list, settle } = await setup({ url: '/office/classes?page=2' });
    const first = await list('UPCOMING');
    expect(queryOf(first.request.urlWithParams).get('page')).toBe('1');
    first.flush(pageRows(1));
    await settle();
    press(root, 'next');
    await settle();
    expect(TestBed.inject(Router).url).toBe('/office/classes?page=3');
  });

  it.each(['0', '-1', 'x', '1.5', '1e20'])('takes page=%s for the first page', async (page) => {
    const { list } = await setup({ url: `/office/classes?page=${page}` });
    expect(queryOf((await list('UPCOMING')).request.urlWithParams).get('page')).toBe('0');
  });

  async function openDelete() {
    const context = await setup();
    await context.load([item({ confirmedCount: 0, waitingCount: 0 }), item({ id: 'k2', title: 'Other' })]);
    await context.menu('Wheel throwing basics');
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((node) => node.textContent?.trim() === 'Delete')
      ?.click();
    await context.settle();
    let read: TestRequest | undefined;
    await vi.waitFor(() => {
      read ??= context.http.match((r) => r.url.endsWith('/staff/classes/k1'))[0];
      expect(read).toBeDefined();
    });
    (read as TestRequest).flush({ hasHistory: false });
    await context.settle();
    const confirm = () => document.querySelector<HTMLButtonElement>('mat-dialog-container button.destructive');
    const send = async () => {
      confirm()?.click();
      await context.settle();
      return context.http.expectOne((r) => r.method === 'DELETE');
    };
    return { ...context, confirm, send };
  }

  // D4: the list has not been read again yet, and the row already says Cancelled, with its old counts.
  it('shows a cancelled class as Cancelled at once, whatever the counts say', async () => {
    const { root, load, menu, settle, http, list } = await setup();
    await load([item()]);
    expect(root.querySelector('tr[mat-row] app-status-chip')?.textContent).toContain('Full');
    await menu('Wheel throwing basics');
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((node) => node.textContent?.trim() === 'Cancel class')
      ?.click();
    await settle();
    let read: TestRequest | undefined;
    await vi.waitFor(() => {
      read ??= http.match((r) => r.url.endsWith('/staff/classes/k1'))[0];
      expect(read).toBeDefined();
    });
    (read as TestRequest).flush({ ...item(), status: 'CANCELLED' });
    await vi.waitFor(() => {
      TestBed.tick();
      expect(root.querySelector('tr[mat-row] app-status-chip')?.textContent).toContain('Cancelled');
    });
    expect(root.querySelector('tr[mat-row]')?.textContent).toContain('2 waiting');
    expect(await list('UPCOMING')).toBeDefined();
  });

  // R9
  it('announces a late result rather than taking the focus from what the person moved on to', async () => {
    const { send, settle, notifier } = await openDelete();
    const request = await send();
    TestBed.inject(MatDialog).closeAll();
    await settle();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    await vi.waitFor(() => expect(notifier.announce).toHaveBeenCalledWith('Wheel throwing basics deleted.'));
    expect(document.activeElement).toBe(elsewhere);
  });

  it('takes the row away and reads the list again once deleted (AC-14.1)', async () => {
    const { root, send, settle, list, notifier } = await openDelete();
    (await send()).flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    // SR-04: focus lands on the result itself, so it is said before anything else; no second message.
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Wheel throwing basics deleted.'));
    expect(notifier.success).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(root.querySelector('table')?.textContent).not.toContain('Wheel throwing basics'));
    expect(await list('UPCOMING')).toBeDefined();
  });

  it('forgets the result line when the tab changes', async () => {
    const { root, send, settle, harness } = await openDelete();
    (await send()).flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    await vi.waitFor(() => expect(root.querySelector('.outcome')).not.toBeNull());
    await harness.navigateByUrl('/office/classes?period=recent');
    await settle();
    expect(root.querySelector('.outcome')).toBeNull();
  });

  it('does nothing to the next page when the answer comes after leaving', async () => {
    const { harness, send, settle, http, notifier } = await openDelete();
    const request = await send();
    TestBed.inject(MatDialog).closeAll();
    harness.fixture.destroy();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(notifier.success).toHaveBeenCalledWith('Wheel throwing basics deleted.');
    http.expectNone((r) => r.method === 'GET' && !r.url.endsWith('/staff/teachers'));
  });

  // Change proposal 2, D2: one teacher's classes, and the price.
  describe('the teacher filter', () => {
    const MIRA = '11111111-1111-4111-8111-111111111111';
    const teachers = { content: [{ id: MIRA, name: 'Mira Chen', role: 'TEACHER' }] };
    type Setup = Awaited<ReturnType<typeof setup>>;
    const offer = async ({ http, settle }: Setup, body: object = teachers, status = 200) => {
      let request: TestRequest | undefined;
      await vi.waitFor(() => {
        TestBed.tick();
        request ??= http.match((r) => r.url.endsWith('/staff/teachers'))[0];
        expect(request).toBeDefined();
      });
      (request as TestRequest).flush(body, { status, statusText: 'x' });
      await settle();
    };
    const select = (root: HTMLElement) => root.querySelector('#class-teacher') as HTMLSelectElement;

    it('offers the active staff and asks for the chosen teacher’s classes, from the first page', async () => {
      const page = await setup({ url: '/office/classes?page=2' });
      await offer(page);
      expect([...select(page.root).options].map((o) => o.textContent?.trim())).toEqual(['All teachers', 'Mira Chen']);
      expect(queryOf((await page.list('UPCOMING')).request.urlWithParams).has('teacherId')).toBe(false);
      select(page.root).value = MIRA;
      select(page.root).dispatchEvent(new Event('change'));
      await page.settle();
      const query = queryOf((await page.list('UPCOMING')).request.urlWithParams);
      expect([query.get('teacherId'), query.get('page')]).toEqual([MIRA, '0']);
      expect(TestBed.inject(Router).url).toBe(`/office/classes?teacher=${MIRA}`);
    });

    it('keeps the teacher on both tabs, whose counts follow, and in the way back', async () => {
      const page = await setup({ url: `/office/classes?teacher=${MIRA}` });
      await offer(page);
      expect(select(page.root).value).toBe(MIRA);
      (await page.list('UPCOMING')).flush(pageOf([item()]));
      const other = await page.list('RECENT', '1');
      expect(queryOf(other.request.urlWithParams).get('teacherId')).toBe(MIRA);
      other.flush(pageOf([], 4));
      await page.settle();
      expect(page.tabs()).toEqual(['Upcoming (1)', 'Last 30 days (4)']);
      const links = [...page.root.querySelectorAll('.tab')].map((tab) => tab.getAttribute('href'));
      expect(links).toEqual([`/office/classes?teacher=${MIRA}`, `/office/classes?period=recent&teacher=${MIRA}`]);
      expect(TestBed.inject(ClassListPlace).params().teacher).toBe(MIRA);
    });

    it.each([
      ['UPCOMING', '', 'Mira Chen has no upcoming classes.'],
      ['RECENT', '&period=recent', 'Mira Chen has no classes in the last 30 days.'],
    ])('says that the teacher has none (%s), and shows all again', async (period, more, heading) => {
      const page = await setup({ url: `/office/classes?teacher=${MIRA}${more}` });
      await offer(page);
      await page.load([], 0, period);
      expect(page.root.querySelector('app-empty-state h2')?.textContent).toBe(heading);
      expect(page.root.textContent).not.toContain('No classes yet');
      page.root.querySelector<HTMLButtonElement>('app-empty-state button')?.click();
      await page.settle();
      expect(TestBed.inject(Router).url).not.toContain('teacher');
      expect(document.activeElement).toBe(select(page.root));
    });

    it('keeps a teacher who isn’t offered in the filter, and says so', async () => {
      const GONE = '22222222-2222-4222-8222-222222222222';
      const page = await setup({ url: `/office/classes?teacher=${GONE}` });
      await offer(page);
      expect(select(page.root).value).toBe(GONE);
      expect(select(page.root).selectedOptions[0].textContent?.trim()).toBe('A teacher not on this list');
    });

    it('sends no teacher for an address that names none', async () => {
      const page = await setup({ url: '/office/classes?teacher=Mira' });
      expect(queryOf((await page.list('UPCOMING')).request.urlWithParams).has('teacherId')).toBe(false);
    });

    it('says when the teachers are loading and when they can’t be loaded', async () => {
      const page = await setup();
      await page.settle();
      expect(page.root.textContent).toContain('Loading the teachers…');
      await offer(page, {}, 500);
      expect(page.root.textContent).toContain('We couldn’t load the teachers.');
      page.root.querySelector<HTMLButtonElement>('.filter button')?.click();
      await offer(page);
      expect(select(page.root).options).toHaveLength(2);
    });

    it('shows the price beside the length, and none for a class without one', async () => {
      const { root, load } = await setup();
      await load([item({ priceUsd: '35.00' }), item({ id: 'k2', priceUsd: null })]);
      const cells = [...root.querySelectorAll('td.mat-column-title')].map((cell) =>
        cell.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(cells[0]).toContain('· $35');
      expect(cells[1]).not.toContain('$');
    });
  });
});
