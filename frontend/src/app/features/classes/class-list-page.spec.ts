import { BreakpointObserver } from '@angular/cdk/layout';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import type { StaffClassListItem } from '../../api/types.gen';
import { Notifier } from '../../core/notifications/notifier';
import { ClassListPage } from './class-list-page';

const item = (over: Partial<StaffClassListItem> = {}): StaffClassListItem => ({
  id: 'k1',
  title: 'Wheel throwing basics',
  startAt: '2027-01-12T23:30:00Z',
  startLocal: '2027-01-12T18:30',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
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
    expect(rows[0]).toContain('2 waiting');
    expect(rows[0]).toContain('Full');
    expect(rows[1]).toContain('Scheduled');
    expect(root.querySelector('a.title')?.getAttribute('href')).toBe('/office/classes/k1/edit');
    expect(notifier.announce).toHaveBeenCalledWith('2 classes');
  });

  it('shows the last 30 days under their own tab, ended or cancelled', async () => {
    const { root, load, tabs } = await setup({ url: '/office/classes?period=recent' });
    await load(
      [item({ started: true }), item({ id: 'k2', title: 'Glazing', status: 'CANCELLED', started: true })],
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
    expect(await menu('Wheel throwing basics')).toEqual(['Edit', 'Copy', 'Delete']);
  });

  it.each([
    ['Full one', ['Edit', 'Copy']],
    ['Started one', ['Copy', 'Delete']],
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
    expect([...(root.querySelector('.card') as Element).querySelectorAll('p')].map((p) => p.textContent)).toContain(
      '8 / 8 booked, 2 waiting',
    );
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

  it('takes the row away and reads the list again once deleted (AC-14.1)', async () => {
    const { root, send, settle, list, notifier } = await openDelete();
    (await send()).flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(notifier.success).toHaveBeenCalledWith('Wheel throwing basics deleted.');
    await vi.waitFor(() => expect(root.textContent).not.toContain('Wheel throwing basics'));
    expect(await list('UPCOMING')).toBeDefined();
  });

  it('does nothing to the next page when the answer comes after leaving', async () => {
    const { harness, send, settle, http, notifier } = await openDelete();
    const request = await send();
    TestBed.inject(MatDialog).closeAll();
    harness.fixture.destroy();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(notifier.success).toHaveBeenCalledWith('Wheel throwing basics deleted.');
    http.expectNone((r) => r.method === 'GET');
  });
});
