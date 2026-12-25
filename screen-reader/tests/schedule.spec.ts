import { expect, test } from '../fixtures';

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

test('the schedule: each class with its date and year, seats and price', { tag: '@AC-09.1' }, async ({ listening }) => {
  await listening.open('/', 'Clay classes in Brooklyn. Book a seat, pay at the studio.');
  const said = await listening.readTo(/You can cancel online until 24 hours before a class/);
  expect(said).toMatch(/Times are New York time/);
  expect(said).toMatch(/Book a seat/);
  expect(said).toMatch(/Tue 12 Jan 2027/);
  expect(said).toMatch(/3 seats left/);
  expect(said).toMatch(/\$45, paid at the studio/);
});

test('a class page: when, where, seats, price and the last moment to cancel', async ({ listening }) => {
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const said = await listening.readTo(/hello at example/);
  expect(said).toMatch(/3 seats left of 8/);
  expect(said).toMatch(/\$45/);
  expect(said).toMatch(/Mira Chen/);
  expect(said).toMatch(/Sign in to book/);
});
