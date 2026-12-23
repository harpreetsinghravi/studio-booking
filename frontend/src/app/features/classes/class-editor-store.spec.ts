import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import type { ClassInput } from '../../api/types.gen';
import { UnconfirmedChange } from '../../core/http/outcome';
import { ClassEditorStore, SimilarClass } from './class-editor-store';

const input: ClassInput = {
  title: 'Pinch pots',
  description: 'A small bowl from a ball of clay.',
  startLocal: '2027-01-16T10:00',
  durationMinutes: 120,
  teacherId: 't1',
  capacity: 6,
  priceUsd: '35.00',
};

const listed = { ...input, id: 'c9', teacherName: 'Mira Chen' };
const schedule = (content: unknown[]) => ({ content, page: { number: 0, size: 100, totalElements: 1, totalPages: 1 } });

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client), ClassEditorStore],
  });
  const store = TestBed.inject(ClassEditorStore);
  const http = TestBed.inject(HttpTestingController);
  const expectRequest = async (method: string, path: string): Promise<TestRequest> => {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      found ??= http.match((r) => r.method === method && r.urlWithParams.split('?')[0].endsWith(path))[0];
      expect(found, `${method} ${path}`).toBeDefined();
    });
    return found as TestRequest;
  };
  return { store, http, expectRequest };
}

const lost = { status: 503, statusText: 'Unavailable' };

describe('ClassEditorStore', () => {
  it('answers the new class’s id', async () => {
    const { store, expectRequest } = setup();
    const created = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush({ id: 'c1' }, { status: 201, statusText: 'Created' });
    expect(await created).toBe('c1');
  });

  it('passes a refusal on without reading anything back', async () => {
    const { store, http, expectRequest } = setup();
    const created = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush({}, { status: 400, statusText: 'Bad Request' });
    await expect(created).rejects.toMatchObject({ status: 400 });
    expect(http.match((r) => r.urlWithParams.includes('/api/v1/classes'))).toHaveLength(0);
  });

  const loseTheAnswer = async (kit: ReturnType<typeof setup>, found: unknown[] | 'lost') => {
    const attempt = kit.store.create(input, 'Mira Chen');
    const settled = attempt.catch((error: unknown) => error);
    (await kit.expectRequest('POST', '/staff/classes')).flush('', lost);
    const read = await kit.expectRequest('GET', '/api/v1/classes');
    if (found === 'lost') read.flush('', lost);
    else read.flush(schedule(found));
    return settled;
  };

  it('reads the schedule back after "busy" (503) and does not send again by itself (K2)', async () => {
    const kit = setup();
    expect(await loseTheAnswer(kit, [])).toBeInstanceOf(UnconfirmedChange);
    expect(kit.http.match((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('points at a like class on the schedule instead of claiming it as the new one (R-3)', async () => {
    const error = await loseTheAnswer(setup(), [listed]);
    expect(error).toBeInstanceOf(SimilarClass);
    expect(error).toMatchObject({ id: 'c9' });
  });

  it('cannot tell when the schedule does not have it yet: it may still be saved (R-3)', async () => {
    expect(await loseTheAnswer(setup(), [])).toBeInstanceOf(UnconfirmedChange);
  });

  it('looks for the unanswered class before sending anything, even after an edit (R-3)', async () => {
    const kit = setup();
    await loseTheAnswer(kit, []);

    const retry = kit.store.create({ ...input, title: 'Pinch pots, again', priceUsd: null }, 'Mira Chen');
    const settled = retry.catch((error: unknown) => error);
    (await kit.expectRequest('GET', '/api/v1/classes')).flush(schedule([listed]));
    expect(await settled).toBeInstanceOf(SimilarClass);
    expect(kit.http.match((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('never sends a class it has found again, but does send a different one', async () => {
    const kit = setup();
    await loseTheAnswer(kit, [listed]);

    const same = kit.store.create({ ...input, description: 'Another description.' }, 'Mira Chen');
    const settled = same.catch((error: unknown) => error);
    (await kit.expectRequest('GET', '/api/v1/classes')).flush(schedule([listed]));
    expect(await settled).toBeInstanceOf(SimilarClass);
    expect(kit.http.match((r) => r.method === 'POST')).toHaveLength(0);

    const other = kit.store.create({ ...input, title: 'Tiles' }, 'Mira Chen');
    (await kit.expectRequest('POST', '/staff/classes')).flush({ id: 'c2' }, { status: 201, statusText: 'Created' });
    expect(await other).toBe('c2');
  });

  it('sends nothing while it still cannot look', async () => {
    const kit = setup();
    expect(await loseTheAnswer(kit, 'lost')).toBeInstanceOf(UnconfirmedChange);

    const retry = kit.store.create(input, 'Mira Chen').catch((error: unknown) => error);
    (await kit.expectRequest('GET', '/api/v1/classes')).flush('', lost);
    expect(await retry).toBeInstanceOf(UnconfirmedChange);
    expect(kit.http.match((r) => r.method === 'POST')).toHaveLength(0);
  });
});
