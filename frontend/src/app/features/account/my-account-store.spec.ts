import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser } from '../../api/types.gen';
import { MyAccountStore } from './my-account-store';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { ...ana, id: 'u2', name: 'Ben Cole', email: 'ben@example.com' };
const profile = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', status: 'ACTIVE' as const };

describe('MyAccountStore', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [MyAccountStore, provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    const user = signal<CurrentUser | null>(ana);
    const account = TestBed.runInInjectionContext(() =>
      TestBed.inject(MyAccountStore).open({
        user,
        isCustomer: computed(() => user()?.role === 'CUSTOMER'),
        refresh: async () => true,
        clear: () => user.set(null),
        whenSessionEnds: () => () => undefined,
        closed: async () => undefined,
      }),
    );
    TestBed.tick();
    return { account, user, backend: TestBed.inject(HttpTestingController) };
  }

  // Another account is signed in, and this tab has not caught up yet: the change still names whose form it was.
  it.each([
    [
      'a save',
      '/api/v1/me/profile',
      (account: ReturnType<typeof setup>['account']) =>
        account.save({ name: 'Ana', phone: null }, { profile: { ...profile, createdAt: '', version: 1 }, etag: '"1"' }),
    ],
    ['closing', '/api/v1/me/closure', (account: ReturnType<typeof setup>['account']) => account.close('secret', 'u1')],
  ])('%s names the account it was loaded for, not whoever is signed in at the press', async (_name, url, send) => {
    const { account, user, backend } = setup();
    user.set(ben);
    void send(account);
    await vi.waitFor(() => {
      const [request] = backend.match((each) => each.url.endsWith(url) && each.method !== 'GET');
      expect(request.request.headers.get('X-Account-Id')).toBe('u1');
    });
  });
});
