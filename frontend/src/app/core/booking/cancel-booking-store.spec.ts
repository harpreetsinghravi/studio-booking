import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { client } from '../../api/client.gen';
import type { CurrentUser, MyBooking } from '../../api/types.gen';
import { ActionsUnderWay } from '../auth/actions-under-way';
import { CancelBookingStore } from './cancel-booking-store';

const BOOKING = '/api/v1/me/bookings/b1';
const CANCEL = '/api/v1/me/bookings/b1/cancel';

const ana: CurrentUser = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const ben: CurrentUser = { id: 'u2', name: 'Ben Cole', email: 'ben@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

const booking = (over: Partial<MyBooking> = {}): MyBooking => ({
  id: 'b1',
  classInfo: {
    id: 'c1',
    title: 'Pinch pots',
    startAt: '2027-01-16T15:00:00Z',
    endAt: '2027-01-16T17:00:00Z',
    teacherName: 'Mira Chen',
    promotionCutoff: '2027-01-16T13:00:00Z',
    status: 'SCHEDULED',
  },
  status: 'CONFIRMED',
  source: 'SELF',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: '2027-01-15T15:00:00Z',
  cancellableOnline: true,
  ...over,
});
const cancelled = booking({ status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false });

describe('CancelBookingStore (US-21)', () => {
  const user = signal<CurrentUser | null>(ana);
  const session = { user, refresh: vi.fn(async () => true), refreshCsrfToken: vi.fn(async () => undefined) };
  let backend: HttpTestingController;
  let navigate: ReturnType<typeof vi.fn>;
  let cancelling: ReturnType<CancelBookingStore['open']>;

  beforeEach(() => {
    vi.clearAllMocks();
    user.set(ana);
    session.refresh.mockImplementation(async () => true);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), CancelBookingStore],
    });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.fn().mockResolvedValue(true);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate as Router['navigate']);
    cancelling = TestBed.runInInjectionContext(() => TestBed.inject(CancelBookingStore).open(session, signal('page')));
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
  const refuse = (url: string, status: number, slug: string, extra: object = {}) =>
    answer(url, { type: `x/${slug}`, title: 'x', status, ...extra }, status);
  const lose = async (url: string) => (await take(url)).error(new ProgressEvent('error'));
  const press = () => cancelling.cancel(booking(), 'u1');

  it('reads the booking, sends once and keeps the cancelled one (AC-21.1)', async () => {
    const done = press();
    void press(); // a second press while it runs does nothing
    await answer(BOOKING, booking());
    const request = await take(CANCEL);
    expect(request.request.method).toBe('POST');
    expect(cancelling.state()?.kind).toBe('sending');
    request.flush(cancelled);
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'cancelled', checked: false, booking: cancelled });
    cancelling.clear();
    expect(cancelling.state()).toBeNull();
  });

  it('says too late with the studio’s phone, and stops offering it (AC-21.3)', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 422, 'too-late-to-cancel', { studioPhone: '(212) 555-0147' });
    await done;
    expect(cancelling.state()).toMatchObject({
      kind: 'too-late',
      studioPhone: '(212) 555-0147',
      booking: { status: 'CONFIRMED', cancellableOnline: false },
    });
  });

  it.each([
    ['cancelled by this person', cancelled, 'already'],
    ['cancelled by staff', booking({ status: 'CANCELLED_BY_STAFF' }), 'by-studio'],
    ['of a cancelled class', booking({ status: 'CANCELLED_BY_STUDIO' }), 'class-cancelled'],
    ['moved meanwhile', booking({ classInfo: { ...booking().classInfo, title: 'Other' } }), 'changed'],
  ] as const)('sends nothing for a booking %s', async (_name, found, kind) => {
    const done = press();
    await answer(BOOKING, found);
    await done;
    backend.expectNone(CANCEL);
    expect(cancelling.state()?.kind).toBe(kind);
  });

  it('says so when the booking is not there (AC-21.4)', async () => {
    const done = press();
    await refuse(BOOKING, 404, 'not-found');
    await done;
    expect(cancelling.state()?.kind).toBe('gone');
  });

  // R2: Ben signs in between the question who is signed in and the read; his session finds no such booking.
  it('doesn’t say "not found" of a booking that another account asked for', async () => {
    const done = press();
    const read = await take(BOOKING);
    session.refresh.mockImplementation(async () => (user.set(ben), true));
    read.flush({ type: 'x/not-found', title: 'x', status: 404 }, { status: 404, statusText: 'x' });
    await done;
    expect(cancelling.state()?.kind).toBe('switched');
    backend.expectNone(CANCEL);
  });

  it('doesn’t say "not found" when nobody can say who asked', async () => {
    const done = press();
    const read = await take(BOOKING);
    session.refresh.mockImplementation(async () => false);
    read.flush({ type: 'x/not-found', title: 'x', status: 404 }, { status: 404, statusText: 'x' });
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'failed' });
  });

  it.each([
    ['class-started', 422, 'started'],
    ['not-found', 404, 'gone'],
  ] as const)('words the refusal %s', async (slug, status, kind) => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, status, slug);
    await done;
    expect(cancelling.state()?.kind).toBe(kind);
  });

  it('reads the booking again when the server says it is not confirmed', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 422, 'booking-not-confirmed');
    await answer(BOOKING, booking({ status: 'CANCELLED_BY_STAFF' }));
    await done;
    expect(cancelling.state()?.kind).toBe('by-studio');
  });

  it('takes "not confirmed" as settled also when the booking can’t be read again', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 422, 'booking-not-confirmed');
    await lose(BOOKING);
    await done;
    expect(cancelling.state()?.kind).toBe('not-confirmed');
  });

  it('says nothing was cancelled when the server was busy', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 503, 'busy');
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'busy' });
  });

  it('counts a lost answer as cancelled when reading back shows it', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await lose(CANCEL);
    await answer(BOOKING, cancelled);
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'cancelled', checked: true });
  });

  it('never repeats a request with a lost answer without reading first', async () => {
    let done = press();
    await answer(BOOKING, booking());
    await lose(CANCEL);
    await lose(BOOKING);
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unread', noAnswer: true });

    done = press();
    await answer(BOOKING, cancelled);
    await done;
    backend.expectNone(CANCEL);
    expect(cancelling.state()).toMatchObject({ kind: 'cancelled', checked: true });
  });

  it('is not sure when the booking still reads as booked after a server error', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await answer(CANCEL, {}, 500);
    await answer(BOOKING, booking());
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unknown', noAnswer: false });
  });

  it('sends nothing when another account was signed in while the question was open', async () => {
    user.set(ben);
    await press();
    expect(session.refresh).not.toHaveBeenCalled();
    expect(cancelling.state()?.kind).toBe('switched');
  });

  it('sends nothing when the server names another account', async () => {
    session.refresh.mockImplementation(async () => {
      user.set(ben);
      return true;
    });
    await press();
    backend.expectNone(BOOKING);
    expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: false });
  });

  it('keeps nothing of an answer that arrives after another account signed in', async () => {
    const done = press();
    await answer(BOOKING, booking());
    const request = await take(CANCEL);
    expect(cancelling.state()?.kind).toBe('sending');
    user.set(ben);
    expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: true });
    request.flush(cancelled);
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: true });
  });

  it('leaves for the signed-out page when the session has ended', async () => {
    session.refresh.mockImplementation(async () => {
      user.set(null);
      return true;
    });
    await press();
    expect(navigate).toHaveBeenCalledWith(['/signed-out'], expect.anything());
  });

  it('sends nothing when it can’t be told who is signed in', async () => {
    session.refresh.mockImplementation(async () => false);
    await press();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'failed' });
  });

  it('gets a new token after a CSRF refusal and says nothing was cancelled', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 403, 'csrf-token');
    await done;
    expect(session.refreshCsrfToken).toHaveBeenCalled();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'failed' });
  });

  // R1, R10: whatever a later press finds, an unanswered request may still land.
  async function loseOne() {
    const done = press();
    await answer(BOOKING, booking());
    await lose(CANCEL);
    await answer(BOOKING, booking());
    await done;
  }
  const busy = async () => {
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 503, 'busy');
    await done;
  };
  const moved = booking({ classInfo: { ...booking().classInfo, title: 'Other' } });

  it('stays unsure when the next press finds the class renamed, and the one after is refused', async () => {
    await loseOne();
    const done = press();
    await answer(BOOKING, moved);
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'changed', unsure: true });
    await busy();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
  });

  it.each([
    ['too-late-to-cancel', 'too-late'],
    ['class-started', 'started'],
  ])('stays unsure through the refusal %s', async (slug, kind) => {
    await loseOne();
    const done = press();
    await answer(BOOKING, booking());
    await refuse(CANCEL, 422, slug);
    await done;
    expect(cancelling.state()).toMatchObject({ kind, unsure: true });
  });

  it('remembers it when the outcome has been cleared, and on another page', async () => {
    await loseOne();
    cancelling.clear();
    await busy();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
    cancelling = TestBed.runInInjectionContext(() => TestBed.inject(CancelBookingStore).open(session, signal('other')));
    await busy();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unknown' });
  });

  it('forgets it once the booking is known to be cancelled', async () => {
    await loseOne();
    const done = press();
    await answer(BOOKING, cancelled);
    await done;
    await busy();
    expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'busy' });
  });

  it('says it is unsure to whoever signed in while the next question was open', async () => {
    await loseOne();
    user.set(ben);
    await press();
    expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: true });
  });

  it('stays unsure when the next try is refused because another account is by then signed in', async () => {
    await loseOne();
    const done = press();
    await answer(BOOKING, booking());
    const request = await take(CANCEL);
    session.refresh.mockImplementation(async () => (user.set(ben), true));
    request.flush({ type: 'x/forbidden', title: 'x', status: 403 }, { status: 403, statusText: 'x' });
    await done;
    expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: true });
  });

  // ADR-009, AC-18.8: the header names whom the question was asked of; the server compares, the page discards.
  describe('the account check', () => {
    const sendAndRefuse = async (discard: () => void = () => undefined) => {
      cancelling = TestBed.runInInjectionContext(() =>
        TestBed.inject(CancelBookingStore).open(session, signal('page'), discard),
      );
      const done = press();
      await answer(BOOKING, booking());
      const request = await take(CANCEL);
      expect(request.request.headers.get('X-Account-Id')).toBe('u1');
      return { done, request };
    };
    const different = { type: 'x/different-account', title: 'x', status: 409 };
    const refused = { status: 409, statusText: 'x' };

    it('says that nothing was cancelled when another person is signed in by the refusal', async () => {
      const discard = vi.fn();
      const { done, request } = await sendAndRefuse(discard);
      session.refresh.mockImplementation(async () => {
        user.set(ben);
        return true;
      });
      request.flush(different, refused);
      await done;
      expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: false, refused: true });
      expect(discard).not.toHaveBeenCalled(); // another person's data is read anew by itself
    });

    it('says the same when the change of person was known before the refusal came', async () => {
      const { done, request } = await sendAndRefuse();
      user.set(ben);
      request.flush(different, refused);
      await done;
      expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: false, refused: true });
    });

    it.each([
      ['is signed in again', true],
      ['can’t be read', false],
    ])('has the page read anew and says it failed when the same person %s', async (_, answered) => {
      const discard = vi.fn();
      const { done, request } = await sendAndRefuse(discard);
      session.refresh.mockImplementation(async () => answered);
      request.flush(different, refused);
      await done;
      expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'failed' });
      expect(discard).toHaveBeenCalledOnce();
    });

    it('leaves for the signed-out page when nobody is signed in', async () => {
      const { done, request } = await sendAndRefuse();
      session.refresh.mockImplementation(async () => {
        user.set(null);
        return true;
      });
      request.flush(different, refused);
      await done;
      expect(navigate).toHaveBeenCalledWith(['/signed-out'], { queryParams: { return: '/' } });
    });

    it('drops what a read-back found when somebody else turns out to be signed in', async () => {
      const done = press();
      await answer(BOOKING, booking());
      await lose(CANCEL);
      session.refresh.mockImplementation(async () => {
        user.set(ben);
        return true;
      });
      await answer(BOOKING, cancelled);
      await done;
      expect(cancelling.state()).toMatchObject({ kind: 'switched', unsure: true });
    });

    it('trusts nothing it read back when who is signed in can’t be read', async () => {
      const done = press();
      await answer(BOOKING, booking());
      await lose(CANCEL);
      session.refresh.mockImplementation(async () => false);
      await answer(BOOKING, cancelled);
      await done;
      expect(cancelling.state()).toMatchObject({ kind: 'failed', problem: 'unread' });
    });
  });

  // SCR-17: a session that ends now is said as one that ended during an action.
  it('counts as under way from the press to its end', async () => {
    const actions = TestBed.inject(ActionsUnderWay);
    const done = press();
    await answer(BOOKING, booking());
    expect(actions.any).toBe(true);
    await answer(CANCEL, cancelled);
    await done;
    expect(actions.any).toBe(false);
  });

  it('does not say "nothing was cancelled" to the next person after a booking that was cancelled', async () => {
    const done = press();
    await answer(BOOKING, booking());
    await answer(CANCEL, cancelled);
    await done;
    user.set(ben);
    expect(cancelling.state()).toMatchObject({ kind: 'switched', refused: false });
  });
});
