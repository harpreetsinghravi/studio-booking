import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import type { StaffAccount } from '../../api/types.gen';
import { ApiError } from '../../core/http/api-error';
import { LostAnswers } from '../../core/http/lost-answers';
import { UnconfirmedChange } from '../../core/http/outcome';
import { StaffStore, deactivateChange, inviteChange, roleChange } from './staff-store';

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
    expect(await invited).toMatchObject({ account: { status: 'INVITED' }, readBack: false });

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
  const current = { ...mira, email: null, createdAt: '2027-01-01T00:00:00Z' } as StaffAccount;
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
      const changed = store.changeRole(current, 'ADMIN', '"3"');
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

    it.each([0, 500, 503])('is not sure when the account does not show the change yet (%i)', async (status) => {
      const done = store.deactivate('a2').catch((e: unknown) => e);
      await new Promise((resolve) => setTimeout(resolve));
      const sent = backend.expectOne(`${path}/deactivate`);
      if (status) sent.flush(problem(status), { status, statusText: 'x' });
      else sent.error(new ProgressEvent('error'));
      await answer(path, mira);
      expect(await done).toBeInstanceOf(UnconfirmedChange);
    });

    it('is not sure when the role does not show yet', async () => {
      const done = store.changeRole(current, 'ADMIN', '"3"').catch((e: unknown) => e);
      await answer(`${path}/role`, problem(503), 503);
      await answer(path, mira);
      expect(await done).toBeInstanceOf(UnconfirmedChange);
    });

    it('keeps the refusal, and reads nothing, when the server was busy and changed nothing', async () => {
      const busy = { type: 'https://example.test/problems/busy', title: 'x', status: 503 };
      const done = store.deactivate('a2').catch((e: unknown) => e);
      await answer(`${path}/deactivate`, busy, 503);
      expect((await done) as ApiError).toMatchObject({ status: 503 });
      const invited = store.invite({ name: 'Ana', email: 'ana@example.com', role: 'TEACHER' }).catch((e: unknown) => e);
      await answer('/api/v1/admin/staff-accounts', busy, 503);
      expect((await invited) as ApiError).toMatchObject({ status: 503 });
    });

    it('says so when the outcome cannot be checked', async () => {
      const done = store.changeRole(current, 'ADMIN', '"3"').catch((e: unknown) => e);
      await answer(`${path}/role`, problem(500), 500);
      await answer(path, problem(500), 500);
      expect(await done).toBeInstanceOf(UnconfirmedChange);
    });

    describe('removing your own admin role with the answer lost (R-6)', () => {
      const own: StaffAccount = { ...current, role: 'ADMIN' };
      const me = { id: 'a2', name: 'Mira Chen', email: 'mira@example.com', status: 'ACTIVE' };

      it('is a success when the session says you are a teacher now', async () => {
        const done = store.changeRole(own, 'TEACHER', '"3"', true);
        await answer(`${path}/role`, problem(503), 503);
        await answer('/api/v1/auth/me', { ...me, role: 'TEACHER' });
        expect((await done).role).toBe('TEACHER');
      });

      it('is not sure while you still read as an admin', async () => {
        const done = store.changeRole(own, 'TEACHER', '"3"', true).catch((e: unknown) => e);
        await answer(`${path}/role`, problem(503), 503);
        await answer('/api/v1/auth/me', { ...me, role: 'ADMIN' });
        expect(await done).toBeInstanceOf(UnconfirmedChange);
      });

      it('says so when the session cannot be read either', async () => {
        const done = store.changeRole(own, 'TEACHER', '"3"', true).catch((e: unknown) => e);
        await answer(`${path}/role`, problem(503), 503);
        await answer('/api/v1/auth/me', problem(503), 503);
        expect(await done).toBeInstanceOf(UnconfirmedChange);
      });
    });

    describe('an invitation with the answer lost (E-03)', () => {
      const body = { name: 'Ana', email: 'ana@example.com', role: 'TEACHER' as const };
      const invited = { ...current, ...body, email: 'Ana@example.com', status: 'INVITED' as const };
      const staff = '/api/v1/admin/staff-accounts';
      const find = `${staff}?page=0&size=50&sort=createdAt%2Cdesc`;
      const pageOf = (content: StaffAccount[]) => ({
        content,
        page: { number: 0, size: 50, totalElements: content.length, totalPages: 1 },
      });
      const reload = async () => {
        TestBed.tick();
        backend.expectOne((r) => list(r.url)).flush(pageOf([]));
      };

      it('is a success when the invitation is there', async () => {
        const done = store.invite(body);
        await answer(staff, problem(503), 503);
        await answer(find, pageOf([invited]));
        expect(await done).toMatchObject({ account: { id: invited.id }, readBack: true });
        await reload();
      });

      it('marks an older matching invitation as read back, never as just sent (N-1)', async () => {
        const older = { ...invited, id: 'a9', createdAt: '2026-01-05T00:00:00Z' };
        const done = store.invite(body);
        await answer(staff, problem(503), 503);
        await answer(find, pageOf([older]));
        expect(await done).toMatchObject({ account: { id: 'a9' }, readBack: true });
        await reload();
      });

      it('is not sure when it is not there yet', async () => {
        const done = store.invite(body).catch((e: unknown) => e);
        await answer(staff, problem(503), 503);
        await answer(find, pageOf([]));
        expect(await done).toBeInstanceOf(UnconfirmedChange);
      });

      it('says it cannot tell, and reads "in use" on a retry as the lost invitation', async () => {
        const first = store.invite(body).catch((e: unknown) => e);
        await answer(staff, problem(500), 500);
        await answer(find, problem(500), 500);
        expect(await first).toBeInstanceOf(UnconfirmedChange);

        const second = store.invite(body);
        await answer(staff, problem(409), 409);
        await answer(find, pageOf([invited]));
        expect(await second).toMatchObject({ account: { id: invited.id }, readBack: true });
        await reload();
      });
    });

    describe('doubt after a lost answer and what a read shows (R11)', () => {
      const doubts = [roleChange('a2', 'ADMIN'), deactivateChange('a2'), inviteChange('ana@example.com')] as const;
      const row = { ...current, email: 'Ana@example.com' };

      async function doubtsAfterReading(account: StaffAccount): Promise<boolean[]> {
        const lost = TestBed.inject(LostAnswers);
        for (const change of doubts) lost.set('u1', change, true);
        store.accounts.reload();
        TestBed.tick();
        backend
          .expectOne((r) => list(r.url))
          .flush({ content: [account], page: { number: 0, size: 50, totalElements: 1, totalPages: 1 } });
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
        return doubts.map((change) => lost.has('u1', change));
      }

      it('keeps the doubt when the list does not show the change', async () => {
        const other = { ...row, id: 'a9', email: 'else@example.com', role: 'ADMIN' as const };
        expect(await doubtsAfterReading(other)).toEqual([true, true, true]);
      });

      it('ends it for a role and an address the list shows', async () => {
        expect(await doubtsAfterReading({ ...row, role: 'ADMIN', status: 'INVITED' })).toEqual([false, true, false]);
      });

      it('ends a deactivation the list shows, not an invitation to that address', async () => {
        expect(await doubtsAfterReading({ ...row, status: 'DEACTIVATED' })).toEqual([true, false, true]);
      });

      it('ends it when the dialog reads the account', async () => {
        const lost = TestBed.inject(LostAnswers);
        lost.set('u1', roleChange('a2', 'ADMIN'), true);
        TestBed.runInInjectionContext(() => store.readAccount(signal('a2')));
        TestBed.tick();
        await answer(path, { ...row, role: 'ADMIN' });
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();
        expect(lost.has('u1', roleChange('a2', 'ADMIN'))).toBe(false);
      });
    });

    it('does not re-read after a refusal', async () => {
      const done = store.deactivate('a2').catch((e: unknown) => e);
      await answer(`${path}/deactivate`, problem(422), 422);
      expect((await done) as ApiError).toMatchObject({ status: 422 });
    });
  });
});
