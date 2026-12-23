import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { UnconfirmedChange } from '../../core/http/outcome';
import { ClassListStore } from './class-list-store';

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client), ClassListStore],
  });
  const store = TestBed.inject(ClassListStore);
  const http = TestBed.inject(HttpTestingController);
  const answer = async (method: string, status: number, body: object | null = null) => {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      found ??= http.match((r) => r.method === method && r.url.endsWith('/staff/classes/k1'))[0];
      expect(found).toBeDefined();
    });
    if (status === 0) found?.error(new ProgressEvent('error'));
    else found?.flush(body, { status, statusText: 'x' });
  };
  return { store, answer };
}

describe('ClassListStore.delete', () => {
  it.each([
    [204, 'deleted'],
    [404, 'gone'],
  ])('answers a %i with "%s"', async (status, outcome) => {
    const { store, answer } = setup();
    const result = store.delete('k1');
    await answer('DELETE', status);
    expect(await result).toBe(outcome);
  });

  it('passes a refusal on', async () => {
    const { store, answer } = setup();
    const result = store.delete('k1');
    const refused = expect(result).rejects.toMatchObject({ status: 422 });
    await answer('DELETE', 422);
    await refused;
  });

  it('takes "busy" as not deleted, without reading anything back', async () => {
    const { store, answer } = setup();
    const result = store.delete('k1');
    const refused = expect(result).rejects.toMatchObject({ status: 503 });
    await answer('DELETE', 503, { type: 'x/busy', title: 'x', status: 503 });
    await refused;
  });

  it('reads back after a lost answer: gone means deleted', async () => {
    const { store, answer } = setup();
    const result = store.delete('k1');
    await answer('DELETE', 0);
    await answer('GET', 404);
    expect(await result).toBe('deleted');
  });

  it.each([200, 500])('claims nothing when the read after a lost answer answers %i', async (status) => {
    const { store, answer } = setup();
    const result = store.delete('k1');
    const unconfirmed = expect(result).rejects.toBeInstanceOf(UnconfirmedChange);
    await answer('DELETE', 503);
    await answer('GET', status, { id: 'k1' });
    await unconfirmed;
  });
});
