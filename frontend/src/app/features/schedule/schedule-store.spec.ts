import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { ScheduleMemory } from './schedule-memory';
import { ScheduleStore } from './schedule-store';

/** Ids are one letter; the letter is also the order of the start times. */
const item = (id: string) => ({ id, title: id, startAt: `2027-01-${id.charCodeAt(0) - 86}T15:00:00Z` });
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

  it('returns to the same rows after Back, with page 0 read again (E-08)', async () => {
    const kit = await loadFirst(['a', 'b'], 2);
    const added = kit.store.loadMore();
    (await kit.next(1)).flush(body(['c'], 1, 2));
    (await kit.next(0)).flush(body(['a', 'b'], 0, 2));
    await added;
    kit.store.opened('c');
    TestBed.tick();
    const memory = TestBed.inject(ScheduleMemory);
    TestBed.resetTestingModule();

    const back = setup({ trigger: 'popstate', memory });
    expect(back.store.loaded()).toBe(true);
    expect(ids(back.store)).toEqual(['a', 'b', 'c']);
    expect(back.store.returnTo).toBe('c');
    (await back.next(0)).flush(body(['a', 'b'], 0, 2));
    await vi.waitFor(() => expect(back.store.hasMore()).toBe(false));
    expect(ids(back.store)).toEqual(['a', 'b', 'c']);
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
