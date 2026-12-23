import { formatDuration, formatPrice } from './class-format';

describe('class formats', () => {
  it('writes lengths in hours and minutes', () => {
    expect([30, 60, 90, 120, 480].map(formatDuration)).toEqual(['30 min', '1 h', '1 h 30 min', '2 h', '8 h']);
  });

  it('writes whole dollars without cents and keeps cents when there are some', () => {
    expect(['45.00', '45.50', '0.00', '999.99'].map(formatPrice)).toEqual(['$45', '$45.50', '$0', '$999.99']);
  });
});
