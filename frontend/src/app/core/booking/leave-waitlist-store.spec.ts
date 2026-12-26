import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyWaitlistEntry } from '../../api/types.gen';
import { ActionsUnderWay } from '../auth/actions-under-way';
import { LeaveWaitlistStore } from './leave-waitlist-store';

const ENTRY = '/api/v1/me/waitlist-entries/e1';
const LEAVE = '/api/v1/me/waitlist-entries/e1/leave';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const entry = (over: Partial<MyWaitlistEntry> = {}): MyWaitlistEntry => ({
  id: 'e1',
  classInfo: {
    id: 'c1',
    title: 'Pinch pots',
    startAt: '2027-01-16T15:00:00Z',
    endAt: '2027-01-16T17:00:00Z',
    teacherName: 'Mira Chen',
    promotionCutoff: '2027-01-16T13:00:00Z',
    status: 'SCHEDULED',
  },
  status: 'WAITING',
  waitlistOpen: true,
  position: 2,
  joinedAt: '2027-01-04T15:00:00Z',
  ...over,
});
const gone = entry({ status: 'LEFT', position: null });

describe('LeaveWaitlistStore (US-27)', () => {
  const user = signal<CurrentUser | null>(ana);
  const session = { user, refresh: vi.fn(async () => true), refreshCsrfToken: vi.fn(async () => undefined) };
  let backend: HttpTestingController;
  let leaving: ReturnType<LeaveWaitlistStore['open']>;

  beforeEach(() => {
    vi.clearAllMocks();
    user.set(ana);
    session.refresh.mockImplementation(async () => true);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), LeaveWaitlistStore],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    leaving = TestBed.runInInjectionContext(() => TestBed.inject(LeaveWaitlistStore).open(session, signal('page')));
  });

  afterEach(() => backend.verify());

  async function take(url: string): Promise<TestRequest> {
    let found: TestRequest | undefined;
    await vi.waitFor(() => {
      found ??= backend.match(url)[0];
      expect(found, url).toBeDefined();
    });
    return found as TestRequest;
  }
  const answer = async (url: string, body: object, status = 200) =>
    (await take(url)).flush(body, { status, statusText: 'x' });
  const refuse = (url: string, status: number, slug: string) =>
    answer(url, { type: `x/${slug}`, title: 'x', status }, status);
  const lose = async (url: string) => (await take(url)).error(new ProgressEvent('error'));
  const press = () => leaving.leave(entry(), 'u1');

  it('reads the place, leaves once and keeps what came back (AC-27.1)', async () => {
    const done = press();
    void press(); // a second press while it runs does nothing
    await answer(ENTRY, entry());
    const request = await take(LEAVE);
    expect(request.request.method).toBe('POST');
    expect(leaving.state()?.kind).toBe('sending');
    request.flush(gone);
    await done;
    expect(leaving.state()).toMatchObject({ kind: 'left', checked: false, entry: gone });
    leaving.clear();
    expect(leaving.state()).toBeNull();
  });

  it.each([
    ['left already', gone, 'already'],
    ['given a seat', entry({ status: 'PROMOTED', position: null }), 'promoted'],
    ['closed', entry({ status: 'NOT_PROMOTED', position: null }), 'ended'],
    ['for a class that moved', entry({ classInfo: { ...entry().classInfo, title: 'Other' } }), 'changed'],
    ['moved up', entry({ position: 1 }), 'moved'],
  ] as const)('sends nothing for a place %s', async (_name, found, kind) => {
    const done = press();
    await answer(ENTRY, found);
    await done;
    backend.expectNone(LEAVE);
    expect(leaving.state()?.kind).toBe(kind);
  });

  it('says when the place is not there (AC-27.3)', async () => {
    const done = press();
    await refuse(ENTRY, 404, 'not-found');
    await done;
    expect(leaving.state()?.kind).toBe('gone');
  });

  // R2: Ben signs in between the question who is signed in and the read; his session finds no such place.
  it.each([
    ['another account asked for', () => (user.set(ben), true), 'switched'],
    ['nobody can say who asked for', () => false, 'failed'],
  ])('doesn’t say "not found" of a place that %s', async (_, then, kind) => {
    const done = leaving.leave(entry(), 'u1');
    const read = await take(ENTRY);
    session.refresh.mockImplementation(async () => then());
    read.flush({ type: 'x/not-found', title: 'x', status: 404 }, { status: 404, statusText: 'x' });
    await done;
    expect(leaving.state()?.kind).toBe(kind);
    backend.expectNone(LEAVE);
  });

  it('reads what happened when the server says the place is no longer waiting', async () => {
    const done = press();
    await answer(ENTRY, entry());
    await refuse(LEAVE, 422, 'entry-not-waiting');
    await answer(ENTRY, entry({ status: 'PROMOTED', position: null }));
    await done;
    expect(leaving.state()?.kind).toBe('promoted');
  });

  it('after a lost answer reads the place, and claims leaving only when it shows it', async () => {
    const done = press();
    await answer(ENTRY, entry());
    await lose(LEAVE);
    await answer(ENTRY, gone);
    await done;
    expect(leaving.state()).toMatchObject({ kind: 'left', checked: true });
  });

  it('never repeats a lost request blindly', async () => {
    const first = press();
    await answer(ENTRY, entry());
    await lose(LEAVE);
    await lose(ENTRY);
    await first;
    expect(leaving.state()).toMatchObject({ kind: 'failed', problem: 'unread' });
    const second = press();
    await answer(ENTRY, gone);
    await second;
    backend.expectNone(LEAVE);
    expect(leaving.state()).toMatchObject({ kind: 'left', checked: true });
  });

  it.each([
    [503, 'busy', 'busy'],
    [400, 'bad-request', 'failed'],
  ] as const)('words a %i answer as %s', async (status, slug, problem) => {
    const done = press();
    await answer(ENTRY, entry());
    await refuse(LEAVE, status, slug);
    await done;
    expect(leaving.state()).toMatchObject({ kind: 'failed', problem });
  });

  describe('after an earlier press got no answer, and may still take effect (N7)', () => {
    beforeEach(async () => {
      const first = press();
      await answer(ENTRY, entry());
      await lose(LEAVE);
      await answer(ENTRY, entry());
      await first;
      expect(leaving.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
    });

    it.each([
      [503, 'busy'],
      [400, 'bad-request'],
    ] as const)('a %i answer to the next press is not told as "nothing changed"', async (status, slug) => {
      const second = press();
      await answer(ENTRY, entry());
      await refuse(LEAVE, status, slug);
      await second;
      expect(leaving.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
    });

    it.each([
      ['moved', entry({ position: 1 })],
      ['changed', entry({ classInfo: { ...entry().classInfo, title: 'Other' } })],
    ] as const)('a place that has %s stays unsure, also for the press after it', async (kind, found) => {
      const second = press();
      await answer(ENTRY, found);
      await second;
      expect(leaving.state()).toMatchObject({ kind, unsure: true });
      const third = leaving.leave(found, 'u1');
      await answer(ENTRY, gone);
      await third;
      expect(leaving.state()).toMatchObject({ kind: 'left', checked: true });
    });
  });

  it('sends nothing for somebody who has signed in meanwhile, and shows them nothing of the place’s owner', async () => {
    session.refresh.mockImplementation(async () => {
      user.set(ben);
      return true;
    });
    await press();
    backend.expectNone(ENTRY);
    expect(leaving.state()?.kind).toBe('switched');
  });

  it('sends nothing when the question was asked of somebody else', async () => {
    await leaving.leave(entry(), 'u9');
    expect(leaving.state()?.kind).toBe('switched');
  });

  // R1: the unanswered request is remembered when the outcome on the page has been cleared.
  it('stays unsure about an unanswered leaving after another action has cleared it', async () => {
    let done = press();
    await answer(ENTRY, entry());
    await lose(LEAVE);
    await answer(ENTRY, entry());
    await done;
    leaving.clear();
    done = press();
    await answer(ENTRY, entry());
    await refuse(LEAVE, 503, 'busy');
    await done;
    expect(leaving.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
  });

  async function loseOne() {
    const done = press();
    await answer(ENTRY, entry());
    await lose(LEAVE);
    await answer(ENTRY, entry());
    await done;
  }

  // R1
  it('says it is unsure to whoever signed in while the next question was open', async () => {
    await loseOne();
    user.set(ben);
    await press();
    expect(leaving.state()).toMatchObject({ kind: 'switched', unsure: true });
  });

  it('stays unsure when the next try is refused because another account is by then signed in', async () => {
    await loseOne();
    const done = press();
    await answer(ENTRY, entry());
    const request = await take(LEAVE);
    session.refresh.mockImplementation(async () => (user.set(ben), true));
    request.flush({ type: 'x/forbidden', title: 'x', status: 403 }, { status: 403, statusText: 'x' });
    await done;
    expect(leaving.state()).toMatchObject({ kind: 'switched', unsure: true });
  });

  // ADR-009: the header names whom the question was asked of.
  describe('the account check', () => {
    const sendAndRefuse = async (discard: () => void = () => undefined) => {
      leaving = TestBed.runInInjectionContext(() =>
        TestBed.inject(LeaveWaitlistStore).open(session, signal('page'), discard),
      );
      const done = press();
      await answer(ENTRY, entry());
      const request = await take(LEAVE);
      expect(request.request.headers.get('X-Account-Id')).toBe('u1');
      return { done, request };
    };
    const different = { type: 'x/different-account', title: 'x', status: 409 };
    const refused = { status: 409, statusText: 'x' };

    it('says that nothing was changed when another person is signed in', async () => {
      const { done, request } = await sendAndRefuse();
      session.refresh.mockImplementation(async () => {
        user.set(ben);
        return true;
      });
      request.flush(different, refused);
      await done;
      expect(leaving.state()).toMatchObject({ kind: 'switched', unsure: false, refused: true });
    });

    it('has the page read anew when the same person is signed in again', async () => {
      const discard = vi.fn();
      const { done, request } = await sendAndRefuse(discard);
      request.flush(different, refused);
      await done;
      expect(leaving.state()).toMatchObject({ kind: 'failed', problem: 'failed' });
      expect(discard).toHaveBeenCalledOnce();
    });

    it('drops what a read-back found when somebody else turns out to be signed in', async () => {
      const done = press();
      await answer(ENTRY, entry());
      await lose(LEAVE);
      session.refresh.mockImplementation(async () => {
        user.set(ben);
        return true;
      });
      await answer(ENTRY, gone);
      await done;
      expect(leaving.state()).toMatchObject({ kind: 'switched', unsure: true });
    });
  });

  it('counts as under way from the press to its end (SCR-17)', async () => {
    const actions = TestBed.inject(ActionsUnderWay);
    const done = press();
    await answer(ENTRY, entry());
    expect(actions.any).toBe(true);
    await answer(LEAVE, gone);
    await done;
    expect(actions.any).toBe(false);
  });

  it('does not say "nothing was changed" to the next person after a place that was left', async () => {
    const done = press();
    await answer(ENTRY, entry());
    await answer(LEAVE, gone);
    await done;
    user.set(ben);
    expect(leaving.state()).toMatchObject({ kind: 'switched', refused: false });
  });
});
