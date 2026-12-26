import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { CancelClassStore } from './cancel-class-store';

const READ = '/api/v1/staff/classes/c1';
const CANCEL = '/api/v1/staff/classes/c1/cancel';

describe('CancelClassStore (US-31)', () => {
  let store: CancelClassStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client)],
    });
    store = TestBed.inject(CancelClassStore);
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    vi.useRealTimers();
    backend.verify();
  });

  async function take(method: string, path: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      found ??= backend.match((r) => r.method === method && r.url.endsWith(path))[0];
      expect(found, `${method} ${path}`).toBeDefined();
    });
    return found as TestRequest;
  }

  it('reads the class as it is now', async () => {
    const read = store.read('c1');
    (await take('GET', READ)).flush({ id: 'c1', title: 'Pinch pots' });
    expect(await read).toMatchObject({ id: 'c1', title: 'Pinch pots' });
  });

  it('answers null only for a class that is gone; a failed read stays a failure', async () => {
    const gone = store.read('c1');
    (await take('GET', READ)).flush({}, { status: 404, statusText: 'Not Found' });
    expect(await gone).toBeNull();

    const failed = store.read('c1').catch((error: unknown) => error);
    (await take('GET', READ)).flush({}, { status: 500, statusText: 'x' });
    expect(await failed).toMatchObject({ status: 500 });
  });

  it('sends one cancellation and answers how many it reached', async () => {
    const cancelled = store.cancel('c1');
    const answer = { classId: 'c1', status: 'CANCELLED', cancelledBookings: 2, cancelledWaitlistEntries: 1 };
    (await take('POST', CANCEL)).flush(answer);
    expect(await cancelled).toEqual(answer);
  });

  it('passes a refusal and a lost answer on, and sends nothing again by itself', async () => {
    const refused = store.cancel('c1').catch((error: unknown) => error);
    (await take('POST', CANCEL)).flush({}, { status: 422, statusText: 'x' });
    expect(await refused).toMatchObject({ status: 422 });

    const lost = store.cancel('c1').catch((error: unknown) => error);
    (await take('POST', CANCEL)).error(new ProgressEvent('error'));
    expect(await lost).toMatchObject({ status: 0 });
  });

  it('keeps the doubt for one person and one class, until it is settled or ten minutes have passed', () => {
    vi.useFakeTimers({ now: new Date('2027-01-04T15:00:00Z') });
    store.remember('u1', 'c1', true);
    expect(store.unsure('u1', 'c1')).toBe(true);
    expect(store.unsure('u2', 'c1')).toBe(false);
    expect(store.unsure('u1', 'c2')).toBe(false);
    store.remember('u1', 'c1', false);
    expect(store.unsure('u1', 'c1')).toBe(false);

    store.remember('u1', 'c1', true);
    vi.advanceTimersByTime(10 * 60_000);
    expect(store.unsure('u1', 'c1')).toBe(false);
  });
});
