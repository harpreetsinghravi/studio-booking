import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import type { ClassInput } from '../../api/types.gen';
import { UnconfirmedChange } from '../../core/http/outcome';
import { ClassEditorStore } from './class-editor-store';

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

  it('finds on the schedule a class whose answer was lost', async () => {
    const { store, expectRequest } = setup();
    const created = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush('', lost);
    (await expectRequest('GET', '/api/v1/classes')).flush(schedule([listed]));
    expect(await created).toBe('c9');
  });

  it('says nothing was saved when the schedule does not have it', async () => {
    const { store, expectRequest } = setup();
    const created = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush('', lost);
    (await expectRequest('GET', '/api/v1/classes')).flush(schedule([]));
    await expect(created).rejects.toMatchObject({ status: 503 });
  });

  it('looks for an unanswered class before sending it again, so a retry never creates a second one', async () => {
    const { store, http, expectRequest } = setup();
    const first = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush('', lost);
    (await expectRequest('GET', '/api/v1/classes')).flush('', lost);
    await expect(first).rejects.toBeInstanceOf(UnconfirmedChange);

    const retry = store.create(input, 'Mira Chen');
    (await expectRequest('GET', '/api/v1/classes')).flush(schedule([listed]));
    expect(await retry).toBe('c9');
    expect(http.match((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('sends nothing while it still cannot look', async () => {
    const { store, http, expectRequest } = setup();
    const first = store.create(input, 'Mira Chen');
    (await expectRequest('POST', '/staff/classes')).flush('', lost);
    (await expectRequest('GET', '/api/v1/classes')).flush('', lost);
    await expect(first).rejects.toBeInstanceOf(UnconfirmedChange);

    const retry = store.create(input, 'Mira Chen');
    (await expectRequest('GET', '/api/v1/classes')).flush('', lost);
    await expect(retry).rejects.toBeInstanceOf(UnconfirmedChange);
    expect(http.match((r) => r.method === 'POST')).toHaveLength(0);
  });
});
