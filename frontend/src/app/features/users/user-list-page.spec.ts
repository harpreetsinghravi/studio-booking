import { HttpClient, HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { UserPage } from '../../api/types.gen';
import { Notifier } from '../../core/notifications/notifier';
import { UserListPage } from './user-list-page';

const page = (content: UserPage['content'], total = content.length): UserPage => ({
  content,
  page: { number: 0, size: 20, totalElements: total, totalPages: 1 },
});
const ada = {
  id: 'u1',
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  roles: ['ADMIN' as const],
  status: 'ACTIVE' as const,
  createdAt: '2026-12-01T10:00:00Z',
};

describe('UserListPage', () => {
  let backend: HttpTestingController;

  async function render(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      imports: [UserListPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Notifier, useValue: { announce: vi.fn(), success: vi.fn(), error: vi.fn() } },
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(UserListPage);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    // Don't await whenStable() here: the pending request keeps the app unstable until it is flushed.
    TestBed.tick();
    return fixture;
  }

  afterEach(() => backend.verify());

  /** The generated client puts the query string in the URL itself. */
  const isUsersRequest = (r: HttpRequest<unknown>) => r.method === 'GET' && r.url.split('?')[0] === '/api/v1/users';
  const query = (r: HttpRequest<unknown>) => new URL(r.urlWithParams, 'http://localhost').searchParams;

  it('requests the first page sorted by name and renders users with status text', async () => {
    const fixture = await render();
    const request = backend.expectOne(isUsersRequest);
    expect(query(request.request).get('sort')).toBe('displayName,asc');
    expect(query(request.request).get('page')).toBe('0');
    request.flush(page([ada]));
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Ada Lovelace');
    expect(text).toContain('Administrator');
    expect(text).toContain('Active');
    expect(text).toContain('1 user');
  });

  it('passes URL filters to the API and offers to clear them when nothing matches', async () => {
    const fixture = await render({ q: 'zzz', status: 'LOCKED' });
    const request = backend.expectOne(isUsersRequest);
    expect(query(request.request).get('q')).toBe('zzz');
    expect(query(request.request).get('status')).toBe('LOCKED');
    request.flush(page([]));
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No users match these filters');
  });

  it('shows an error state with a retry when loading fails', async () => {
    const fixture = await render();
    backend
      .expectOne(isUsersRequest)
      .flush(
        { type: 'about:blank', title: 'Error', status: 500, correlationId: 'ref-9' },
        { status: 500, statusText: 'Server Error' },
      );
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Users couldn’t be loaded');
    expect(text).toContain('ref-9');
  });
});
