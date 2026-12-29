import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { client } from '../../api/client.gen';
import { errorInterceptor } from '../http/error-interceptor';
import { AuthStore, SignOutUnconfirmed } from './auth-store';

const ana = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const LIST = '/api/v1/me/booking-items';

// r1: a page's read that is still on its way when Sign out is pressed is refused once the session is over.
describe('a 401 to a page’s request while signing out', () => {
  let backend: HttpTestingController;
  let store: AuthStore;
  let navigate: ReturnType<typeof vi.fn>;

  const settle = () => new Promise((resolve) => setTimeout(resolve));
  async function respond(path: string, status: number, body: object | null = null) {
    await settle();
    backend.expectOne((r) => r.url.endsWith(path)).flush(body, { status, statusText: 'x' });
    await settle();
  }
  /** The page's own request, sent before the sign-out. */
  function listOnItsWay() {
    const refused = firstValueFrom(TestBed.inject(HttpClient).get(LIST)).catch(
      (error: { status: number }) => error.status,
    );
    return { refused, request: backend.expectOne(LIST) };
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) as never;
    store = TestBed.inject(AuthStore);
    const read = store.refresh();
    await respond('/auth/me', 200, ana);
    await read;
  });

  const refuse = (request: ReturnType<typeof listOnItsWay>['request']) =>
    request.flush(null, { status: 401, statusText: 'x' });

  it.each(['before', 'after'])('goes nowhere when it arrives %s the answer to the sign-out', async (order) => {
    const list = listOnItsWay();
    const out = store.signOut();
    if (order === 'before') refuse(list.request);
    await respond('/auth/logout', 204);
    if (order === 'after') refuse(list.request);
    await respond('/auth/csrf', 204);
    await out;
    expect(await list.refused).toBe(401);
    expect(navigate).not.toHaveBeenCalled();
    expect(store.isAuthenticated()).toBe(false);
  });

  it('counts a refused sign-out as done where the session turns out to be over', async () => {
    const list = listOnItsWay();
    const out = store.signOut();
    refuse(list.request);
    await respond('/auth/logout', 429);
    await respond('/auth/csrf', 204);
    await respond('/auth/me', 401);
    await respond('/auth/csrf', 204);
    await expect(out).resolves.toBeUndefined();
    expect(store.isAuthenticated()).toBe(false);
  });

  it('says nobody knows where that read fails too', async () => {
    const list = listOnItsWay();
    const out = store.signOut().catch((error: unknown) => error);
    refuse(list.request);
    await respond('/auth/logout', 429);
    await respond('/auth/csrf', 204);
    await respond('/auth/me', 502);
    expect(await out).toBeInstanceOf(SignOutUnconfirmed);
    expect(store.isAuthenticated()).toBe(true);
  });

  it('leaves a session that ends after a refused sign-out handled as ever', async () => {
    const out = store.signOut().catch(() => 'refused');
    await respond('/auth/logout', 429);
    await respond('/auth/csrf', 204);
    expect(await out).toBe('refused');
    const list = listOnItsWay();
    refuse(list.request);
    await list.refused;
    expect(store.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
  });
});
