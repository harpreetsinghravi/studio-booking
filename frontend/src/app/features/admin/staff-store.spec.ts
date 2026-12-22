import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { ApiError } from '../../core/http/api-error';
import { StaffStore, UnconfirmedChange } from './staff-store';

describe('StaffStore', () => {
  let store: StaffStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), StaffStore] });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(StaffStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const list = (url: string) => url.startsWith('/api/v1/admin/staff-accounts');

  it('reads staff sorted by name, never customers (the endpoint only lists staff)', async () => {
    TestBed.tick();
    const request = backend.expectOne((r) => list(r.url) && r.method === 'GET');
    expect(request.request.urlWithParams).toContain('sort=name%2Casc');
    expect(request.request.urlWithParams).toContain('size=50');
    request.flush({ content: [], page: { number: 0, size: 50, totalElements: 0, totalPages: 0 } });
  });

  it('invites by POST and reloads the list', async () => {
    TestBed.tick();
    backend
      .expectOne((r) => list(r.url) && r.method === 'GET')
      .flush({
        content: [],
        page: { number: 0, size: 50, totalElements: 0, totalPages: 0 },
      });

    const invited = store.invite({ name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER' });
    await new Promise((resolve) => setTimeout(resolve));
    const post = backend.expectOne((r) => list(r.url) && r.method === 'POST');
    expect(post.request.body).toEqual({ name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER' });
    post.flush(
      {
        id: 'a2',
        name: 'Mira Chen',
        email: 'mira@example.com',
        role: 'TEACHER',
        status: 'INVITED',
        createdAt: '2027-01-01T00:00:00Z',
        version: 0,
      },
      { status: 201, statusText: 'Created' },
    );
    expect((await invited).status).toBe('INVITED');

    TestBed.tick();
    backend
      .expectOne((r) => list(r.url) && r.method === 'GET')
      .flush({
        content: [],
        page: { number: 0, size: 50, totalElements: 0, totalPages: 0 },
      });
  });

  it('throws an ApiError when the email is already in use (AC-03.4)', async () => {
    TestBed.tick();
    backend
      .expectOne((r) => list(r.url) && r.method === 'GET')
      .flush({ content: [], page: { number: 0, size: 50, totalElements: 0, totalPages: 0 } });
    const invited = store.invite({ name: 'Ana', email: 'ANA@example.com', role: 'TEACHER' }).catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve));
    backend
      .expectOne((r) => list(r.url) && r.method === 'POST')
      .flush(
        { type: 'https://example.test/problems/email-in-use', title: 'x', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    const error = await invited;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
  });

  const mira = { id: 'a2', name: 'Mira Chen', role: 'TEACHER', status: 'ACTIVE', version: 3 };
  const path = '/api/v1/admin/staff-accounts/a2';
  async function answer(url: string, body: object | null, status = 200) {
    await new Promise((resolve) => setTimeout(resolve));
    const request = backend.expectOne(url);
    request.flush(body, { status, statusText: 'x' });
    return request.request;
  }
  const problem = (status: number) => ({ type: 'https://example.test/problems/x', title: 'x', status });

  it('shows the new version of a row at once, then re-reads the list', async () => {
    const page = { number: 0, size: 50, totalElements: 1, totalPages: 1 };
    const row = { id: 'a2', name: 'Mira Chen', role: 'TEACHER', status: 'ACTIVE', version: 3 } as const;
    TestBed.tick();
    backend.expectOne((r) => list(r.url)).flush({ content: [row], page });
    await new Promise((resolve) => setTimeout(resolve));

    store.apply({ ...row, status: 'DEACTIVATED', email: null, createdAt: '2027-01-01T00:00:00Z' });
    expect(store.accounts.value()?.content[0].status).toBe('DEACTIVATED');

    TestBed.tick();
    backend.expectOne((r) => list(r.url)).flush({ content: [], page });
  });

  it('reads one account by id', () => {
    const account = TestBed.runInInjectionContext(() => store.readAccount(signal('a2')));
    TestBed.tick();
    backend.expectOne((r) => r.url === '/api/v1/admin/staff-accounts/a2').flush({ id: 'a2' });
    backend.expectOne((r) => list(r.url)).flush({ content: [], page: { number: 0, size: 50 } });
    expect(account).toBeDefined();
  });

  describe('changes to one account', () => {
    beforeEach(() => {
      TestBed.tick();
      backend
        .expectOne((r) => list(r.url))
        .flush({ content: [], page: { number: 0, size: 50, totalElements: 0, totalPages: 0 } });
    });

    it('changes a role with the version as If-Match (AC-05.1)', async () => {
      const changed = store.changeRole('a2', 'ADMIN', '"3"');
      const request = await answer(`${path}/role`, { ...mira, role: 'ADMIN' });
      expect(request.method).toBe('PUT');
      expect(request.headers.get('If-Match')).toBe('"3"');
      expect(request.body).toEqual({ role: 'ADMIN' });
      expect((await changed).role).toBe('ADMIN');
    });

    it('reports success when the answer was lost but the account is deactivated', async () => {
      const done = store.deactivate('a2');
      await answer(`${path}/deactivate`, problem(503), 503);
      await answer(path, { ...mira, status: 'DEACTIVATED' });
      expect((await done).status).toBe('DEACTIVATED');
    });

    it('keeps the failure when the account shows that nothing changed', async () => {
      const done = store.deactivate('a2').catch((e: unknown) => e);
      await answer(`${path}/deactivate`, problem(503), 503);
      await answer(path, mira);
      expect((await done) as ApiError).toMatchObject({ status: 503 });
    });

    it('says so when the outcome cannot be checked', async () => {
      const done = store.changeRole('a2', 'ADMIN', '"3"').catch((e: unknown) => e);
      await answer(`${path}/role`, problem(500), 500);
      await answer(path, problem(500), 500);
      expect(await done).toBeInstanceOf(UnconfirmedChange);
    });

    it('does not re-read after a refusal', async () => {
      const done = store.deactivate('a2').catch((e: unknown) => e);
      await answer(`${path}/deactivate`, problem(422), 422);
      expect((await done) as ApiError).toMatchObject({ status: 422 });
    });
  });
});
