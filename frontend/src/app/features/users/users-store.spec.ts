import { HttpClient, HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { ApiError } from '../../core/http/api-error';
import { UsersStore } from './users-store';

const user = {
  id: 'u1',
  email: 'g@example.com',
  displayName: 'Grace',
  roles: ['USER' as const],
  status: 'ACTIVE' as const,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  version: 3,
};
const tick = () => new Promise((resolve) => setTimeout(resolve));

describe('UsersStore', () => {
  let store: UsersStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(UsersStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('creates a user and returns its ETag', async () => {
    const result = store.create({
      email: 'g@example.com',
      displayName: 'Grace',
      roles: ['USER'],
      initialPassword: 'twelve chars!!',
    });
    await tick();
    const request = backend.expectOne({ method: 'POST', url: '/api/v1/users' });
    expect(request.request.body).toMatchObject({ initialPassword: 'twelve chars!!' });
    request.flush(user, { status: 201, statusText: 'Created', headers: new HttpHeaders({ ETag: '"0"' }) });
    await expect(result).resolves.toEqual({ data: user, etag: '"0"' });
  });

  it('sends If-Match on update and surfaces 412 as ApiError', async () => {
    const result = store.update('u1', '"3"', { displayName: 'Grace H', roles: ['USER'], status: 'ACTIVE' });
    await tick();
    const request = backend.expectOne({ method: 'PUT', url: '/api/v1/users/u1' });
    expect(request.request.headers.get('If-Match')).toBe('"3"');
    request.flush(
      { type: 'about:blank', title: 'Precondition Failed', status: 412 },
      { status: 412, statusText: 'Precondition Failed' },
    );
    await expect(result).rejects.toMatchObject({ status: 412 } satisfies Partial<ApiError>);
  });

  it('loads one user only when an id is present', async () => {
    const id = TestBed.runInInjectionContext(() => {
      const resource = store.one(() => undefined);
      return resource;
    });
    TestBed.tick();
    backend.expectNone(() => true);
    expect(id.hasValue()).toBe(false);
  });
});
