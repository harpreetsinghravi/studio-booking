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
      sentEarlier: [],
      notHeld: [],
      putBack: false,
      cause: 'other',
    });
  });

  // R-3: a locked time is never "yours", and is never said to be shown as yours.
  it('takes their time on a locked class, and says that mine was put back', () => {
    const at = (time: string) => ({ ...base, start: { date: '2027-01-12', time } });
    expect(mergeStale(at('18:30'), at('19:00'), at('20:00'), true)).toMatchObject({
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
    expect(mergeStale(base, same, same)).toMatchObject({ model: same, updated: [], conflicting: [], putBack: false });
  });

  // OI-G5: a lost save is matched field by field, so a change by someone else doesn't hide it.
  it('keeps a title put back after a lost save, when someone else changed another field', () => {
    const lost = { ...base, title: 'A' };
    const theirs = { ...base, title: 'A', capacity: '12' };
    expect(mergeStale(base, base, theirs, false, [lost])).toEqual({
      model: { ...base, capacity: '12' },
      updated: ['capacity'],
      conflicting: [],
      sentEarlier: ['title'],
      notHeld: [],
      putBack: false,
      cause: 'other',
    });
  });

  it('calls it their own save only when the class holds all that was sent', () => {
    const lost = { ...base, title: 'A' };
    expect(mergeStale(base, lost, lost, false, [lost]).cause).toBe('own');
    expect(mergeStale(base, lost, base, false, [lost])).toMatchObject({ cause: 'unseen', notHeld: ['title'] });
  });

  it('says so when nothing that shows in a field has moved', () => {
    expect(mergeStale(base, { ...base, title: 'Mine' }, base).cause).toBe('unseen');
  });
});
