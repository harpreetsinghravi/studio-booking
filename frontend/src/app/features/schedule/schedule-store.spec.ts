import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { ScheduleStore } from './schedule-store';

const item = (id: string) => ({ id, title: id });
const body = (ids: string[], number: number, totalPages: number) => ({
  content: ids.map(item),
  page: { number, size: 20, totalElements: 30, totalPages },
});

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client), ScheduleStore],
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
  it('appends further pages without repeating a class that moved between pages', async () => {
    const { store, next } = setup();
    (await next(0)).flush(body(['a', 'b'], 0, 2));
    await vi.waitFor(() => expect(store.loaded()).toBe(true));
    expect(store.hasMore()).toBe(true);

    const added = store.loadMore();
    const second = store.loadMore();
    (await next(1)).flush(body(['b', 'c'], 1, 2));
    expect(await added).toBe(1);
    expect(await second).toBe(0);
    expect(store.classes().map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(store.hasMore()).toBe(false);
  });

  it('keeps what is shown when the next page fails, and tries again', async () => {
    const { store, next } = setup();
    (await next(0)).flush(body(['a'], 0, 2));
    await vi.waitFor(() => expect(store.loaded()).toBe(true));
    const failed = store.loadMore();
    (await next(1)).flush('', { status: 503, statusText: 'Unavailable' });
    expect(await failed).toBe(0);
    expect(store.moreFailed()).toBe(true);
    expect(store.hasMore()).toBe(true);
    const again = store.loadMore();
    (await next(1)).flush(body(['d'], 1, 2));
    expect(await again).toBe(1);
    expect(store.moreFailed()).toBe(false);
  });
});
