import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { ApiError } from '../../core/http/api-error';
import { StaffStore } from './staff-store';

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
});
