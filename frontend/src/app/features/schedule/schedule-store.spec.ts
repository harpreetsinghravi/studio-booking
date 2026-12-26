import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { ScheduleMemory } from './schedule-memory';
import { ScheduleStore } from './schedule-store';

/** Ids are one letter; the letter is also the order of the start times. */
const item = (id: string) => ({ id, title: id, startAt: `2030-01-${id.charCodeAt(0) - 86}T15:00:00Z` });
const body = (ids: string[], number: number, totalPages: number) => ({
  content: ids.map(item),
  page: { number, size: 20, totalElements: 30, totalPages },
});

function setup(back?: { trigger: string; memory: ScheduleMemory }) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideHeyApiClient(client),
      ScheduleStore,
      ...(back
        ? [
            { provide: ScheduleMemory, useValue: back.memory },
            { provide: Router, useValue: { currentNavigation: () => ({ trigger: back.trigger }) } },
          ]
        : []),
    ],
  });
  const store = TestBed.inject(ScheduleStore);
  const http = TestBed.inject(HttpTestingController);
  const next = async (page: number) => {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      TestBed.tick();
      found ??= http.match((r) => r.urlWithParams.includes(`page=${page}&`))[0];
      expect(found, `page ${page}`).toBeDefined();
    });
    return found as TestRequest;
  };
  return { store, http, next };
}

describe('ScheduleStore', () => {
  const loadFirst = async (ids: string[], totalPages: number) => {
    const kit = setup();
    (await kit.next(0)).flush(body(ids, 0, totalPages));
    await vi.waitFor(() => expect(kit.store.loaded()).toBe(true));
    return kit;
  };
  const ids = (store: ScheduleStore) => store.classes().map((c) => c.id);

  it('appends further pages without repeating a class that moved between pages', async () => {
    const { store, next } = await loadFirst(['a', 'b'], 2);
    expect(store.hasMore()).toBe(true);

    const added = store.loadMore();
    const second = store.loadMore();
    (await next(1)).flush(body(['b', 'c'], 1, 2));
    (await next(0)).flush(body(['a', 'b'], 0, 2));
    expect(await added).toEqual(['c']);
    expect(await second).toEqual([]);
    expect(ids(store)).toEqual(['a', 'b', 'c']);
    expect(store.hasMore()).toBe(false);
  });

  it('shows a class that moved to the page before because one had started (R-2)', async () => {
    const { store, next } = await loadFirst(['a', 'b'], 2);
    const added = store.loadMore();
    // "a" has started: "c" is now on page 0, and page 1 begins with "d".
    (await next(1)).flush(body(['d'], 1, 2));
    (await next(0)).flush(body(['b', 'c'], 0, 2));
    expect(await added).toEqual(['c', 'd']);
    expect(ids(store)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('reads from the start again when a whole page has left the list (R-2)', async () => {
    const { store, next } = await loadFirst(['a', 'b'], 3);
    const added = store.loadMore();
    (await next(1)).flush(body(['g'], 1, 2));
    (await next(0)).flush(body(['e', 'f'], 0, 2));
    (await next(0)).flush(body(['e', 'f'], 0, 2));
    (await next(1)).flush(body(['g'], 1, 2));
    expect(await added).toEqual(['e', 'f', 'g']);
    expect(ids(store)).toEqual(['e', 'f', 'g']);
    expect(store.hasMore()).toBe(false);
  });

  /** Two pages loaded, "c" (on the second) opened, then Back. */
  const comeBack = async (first = ['a', 'b'], second = ['c', 'd'], totalPages = 2) => {
    const kit = await loadFirst(first, totalPages);
    const added = kit.store.loadMore();
    (await kit.next(1)).flush(body(second, 1, totalPages));
    (await kit.next(0)).flush(body(first, 0, totalPages));
    await added;
    kit.store.opened('c', 200);
    TestBed.tick();
    const memory = TestBed.inject(ScheduleMemory);
    TestBed.resetTestingModule();
    return setup({ trigger: 'popstate', memory });
  };

  it('shows the same rows at once after Back, then reads every page they covered again (E-08, N-1)', async () => {
    const back = await comeBack();
    expect(back.store.loaded()).toBe(true);
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);
    expect(back.store.returnTo).toBe('c');
    expect(back.store.returnTop).toBe(200);

    const before = vi.fn(() => ids(back.store));
    const refreshed = back.store.refresh(before);
    (await back.next(1)).flush(body(['c', 'd'], 1, 2));
    (await back.next(0)).flush(body(['a', 'b'], 0, 2));
    await refreshed;
    expect(before).toHaveReturnedWith(['a', 'b', 'c', 'd']);
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);
    expect(back.store.hasMore()).toBe(false);
    expect(back.store.outdated()).toBe(false);
  });

  // ADR-003: which classes have started is the server's to say, not this device's.
  it.each(['2020-01-01T00:00:00Z', '2040-01-01T00:00:00Z'])(
    'keeps every kept class until the server answers, on a device that thinks it is %s (N-1a, RULE-15)',
    async (now) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date(now));
        const back = await comeBack();
        expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);
        const refreshed = back.store.refresh();
        // "a" has started: the server no longer lists it.
        (await back.next(1)).flush(body(['d'], 1, 2));
        (await back.next(0)).flush(body(['b', 'c'], 0, 2));
        await refreshed;
        expect(ids(back.store)).toEqual(['b', 'c', 'd']);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('starts afresh when nothing was kept', () => {
    const memory = new ScheduleMemory();
    memory.snapshot = { classes: [], nextPage: 1, totalPages: 1 };
    const { store } = setup({ trigger: 'popstate', memory });
    expect(store.restored).toBeNull();
    expect(store.loaded()).toBe(false);
  });

  it('replaces a kept row with what it says now (N-1b)', async () => {
    const back = await comeBack();
    const refreshed = back.store.refresh();
    (await back.next(1)).flush({ ...body(['c', 'd'], 1, 2), content: [{ ...item('c'), seatsLeft: 0 }, item('d')] });
    (await back.next(0)).flush(body(['a', 'b'], 0, 2));
    await refreshed;
    expect(back.store.classes().find((c) => c.id === 'c')?.seatsLeft).toBe(0);
  });

  it('shows a class added among the later pages, and loses none that has gone (N-1c)', async () => {
    const back = await comeBack(['a', 'b'], ['d', 'e']);
    const refreshed = back.store.refresh();
    (await back.next(1)).flush(body(['c', 'd'], 1, 3));
    (await back.next(0)).flush(body(['a', 'b'], 0, 3));
    await refreshed;
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);
    expect(back.store.hasMore()).toBe(true);
  });

  it('reads one page further when the class to return to has moved onto it', async () => {
    const back = await comeBack(['a', 'b'], ['c', 'd']);
    const refreshed = back.store.refresh();
    (await back.next(1)).flush(body(['b'], 1, 3));
    (await back.next(0)).flush(body(['a'], 0, 3));
    (await back.next(2)).flush(body(['c', 'd'], 2, 3));
    await refreshed;
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);
    expect(back.store.hasMore()).toBe(false);
  });

  it('holds "Show more" until the re-read is in, so what it adds stays (N-1d)', async () => {
    const back = await comeBack(['a', 'b'], ['c', 'd'], 3);
    void back.store.refresh();
    const added = back.store.loadMore();
    expect(back.store.loadingMore()).toBe(true);
    const second = await back.next(1);
    expect(back.http.match((r) => r.urlWithParams.includes('page=2&'))).toHaveLength(0);
    second.flush(body(['c', 'd'], 1, 3));
    (await back.next(0)).flush(body(['a', 'b'], 0, 3));
    (await back.next(2)).flush(body(['e'], 2, 3));
    (await back.next(1)).flush(body(['c', 'd'], 1, 3));
    expect(await added).toEqual(['e']);
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('says the list may be out of date when the re-read fails, and clears that when it works (N-1)', async () => {
    const back = await comeBack(['a', 'b'], ['c', 'd'], 3);
    const failed = back.store.refresh();
    (await back.next(1)).flush('', { status: 503, statusText: 'Unavailable' });
    await failed;
    expect(back.store.outdated()).toBe(true);
    expect(ids(back.store)).toEqual(['a', 'b', 'c', 'd']);

    // "Show more" reads again first, and adds nothing to a list it can't bring up to date.
    const added = back.store.loadMore();
    (await back.next(1)).flush('', { status: 503, statusText: 'Unavailable' });
    expect(await added).toEqual([]);
    expect(back.store.moreFailed()).toBe(true);

    const again = back.store.refresh();
    (await back.next(1)).flush(body(['c'], 1, 2));
    (await back.next(0)).flush(body(['a', 'b'], 0, 2));
    await again;
    expect(back.store.outdated()).toBe(false);
    expect(ids(back.store)).toEqual(['a', 'b', 'c']);
  });

  it('uses the way back once (F-1)', async () => {
    const back = await comeBack();
    const memory = TestBed.inject(ScheduleMemory);
    TestBed.tick();
    TestBed.resetTestingModule();

    const again = setup({ trigger: 'popstate', memory });
    expect(back.store.returnTo).toBe('c');
    expect(again.store.returnTo).toBeNull();
    expect(again.store.returnTop).toBeNull();
  });

  it('starts afresh when the schedule is opened by a link', () => {
    const memory = new ScheduleMemory();
    memory.snapshot = { classes: [], nextPage: 2, totalPages: 3 };
    const { store } = setup({ trigger: 'imperative', memory });
    expect(store.restored).toBeNull();
    expect(store.loaded()).toBe(false);
  });

  it('keeps what is shown when the next page fails, and tries again', async () => {
    const { store, next } = setup();
    (await next(0)).flush(body(['a'], 0, 2));
    await vi.waitFor(() => expect(store.loaded()).toBe(true));
    const failed = store.loadMore();
    (await next(1)).flush('', { status: 503, statusText: 'Unavailable' });
    expect(await failed).toEqual([]);
    expect(store.moreFailed()).toBe(true);
    expect(store.hasMore()).toBe(true);
    const again = store.loadMore();
    (await next(1)).flush(body(['d'], 1, 2));
    (await next(0)).flush(body(['a'], 0, 2));
    expect(await again).toEqual(['d']);
    expect(store.moreFailed()).toBe(false);
  });
});
