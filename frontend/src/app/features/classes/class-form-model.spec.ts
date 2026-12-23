import { EMPTY_CLASS, mergeStale, sameClass } from './class-form-model';

const base = { ...EMPTY_CLASS, title: 'Pinch pots', teacherId: 't1', durationMinutes: '120', price: '45' };

describe('sameClass', () => {
  it('compares what the server would get', () => {
    expect(sameClass(base, { ...base, price: '45.00', title: ' Pinch pots ' })).toBe(true);
    expect(sameClass(base, { ...base, start: { date: '2027-01-01', time: '10:00' } })).toBe(false);
  });
});

describe('mergeStale', () => {
  it('keeps my changes, takes theirs elsewhere and names what both changed', () => {
    const mine = { ...base, title: 'Mine', capacity: '10' };
    const theirs = { ...base, title: 'Theirs', price: '50' };
    expect(mergeStale(base, mine, theirs)).toEqual({
      model: { ...mine, price: '50' },
      updated: ['price'],
      conflicting: ['title'],
      putBack: false,
    });
  });

  // R-3: a locked time is never "yours", and is never said to be shown as yours.
  it('takes their time on a locked class, and says that mine was put back', () => {
    const at = (time: string) => ({ ...base, start: { date: '2027-01-12', time } });
    expect(mergeStale(at('18:30'), at('19:00'), at('20:00'), true)).toEqual({
      model: at('20:00'),
      updated: ['start'],
      conflicting: [],
      putBack: true,
    });
    expect(mergeStale(at('18:30'), at('19:00'), at('18:30'), true)).toMatchObject({
      model: at('18:30'),
      updated: [],
      conflicting: [],
      putBack: true,
    });
  });

  it('is no conflict when both made the same change', () => {
    const same = { ...base, title: 'Same' };
    expect(mergeStale(base, same, same)).toEqual({ model: same, updated: [], conflicting: [], putBack: false });
  });
});
