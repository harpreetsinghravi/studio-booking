import { waitInWords } from './wait-minutes';

describe('waitInWords (SCR-02, the booking and joining limits)', () => {
  it.each([
    [undefined, '15 minutes'],
    [1, '1 minute'],
    [61, '2 minutes'],
    [3600, '60 minutes'],
    [3601, 'about 2 hours'],
    [86_400, 'about 24 hours'],
  ])('says %s seconds as "%s"', (seconds, words) => {
    expect(waitInWords(seconds)).toBe(words);
  });
});
