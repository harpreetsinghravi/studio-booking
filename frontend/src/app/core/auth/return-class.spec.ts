import { TestBed } from '@angular/core/testing';
import { ReturnClass, forgetExpiredClass, isClassPath } from './return-class';

const pots = { path: '/classes/k1', title: 'Pinch pots' };

describe('ReturnClass', () => {
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the class for as long as the confirmation link works, then forgets it', () => {
    vi.useFakeTimers({ now: new Date('2027-01-04T10:00:00Z') });
    const store = TestBed.inject(ReturnClass);
    store.remember(pots);
    vi.setSystemTime(new Date('2027-01-05T09:59:00Z'));
    expect(store.read()).toEqual(pots);
    vi.setSystemTime(new Date('2027-01-05T10:01:00Z'));
    expect(store.read()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  // R4: the privacy notice promises it, also to someone who never opens the confirmation page again.
  it('removes an expired class when the site starts, and any class on request', () => {
    localStorage.setItem('return-class', JSON.stringify({ ...pots, until: Date.now() - 1 }));
    TestBed.runInInjectionContext(forgetExpiredClass);
    expect(localStorage.length).toBe(0);

    TestBed.inject(ReturnClass).remember(pots);
    TestBed.runInInjectionContext(forgetExpiredClass);
    expect(localStorage.length).toBe(1);
    TestBed.inject(ReturnClass).forget();
    expect(localStorage.length).toBe(0);
  });

  it.each(['//evil.example', '/classes/a/b', '/office/classes', 'https://evil.example/classes/1'])(
    'takes nothing but a class page (%s)',
    (path) => {
      expect(isClassPath(path)).toBe(false);
      localStorage.setItem('return-class', JSON.stringify({ path, title: 'x', until: Date.now() + 1000 }));
      expect(TestBed.inject(ReturnClass).read()).toBeNull();
    },
  );

  it('does without when the browser refuses storage or holds something else', () => {
    localStorage.setItem('return-class', 'not json');
    expect(TestBed.inject(ReturnClass).read()).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => TestBed.inject(ReturnClass).remember(pots)).not.toThrow();
  });
});
