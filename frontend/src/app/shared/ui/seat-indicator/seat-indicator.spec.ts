import { TestBed } from '@angular/core/testing';
import { SeatAvailability, SeatIndicator } from './seat-indicator';

async function render(availability: SeatAvailability, seatsLeft: number, showCapacity = false) {
  const fixture = TestBed.createComponent(SeatIndicator);
  fixture.componentRef.setInput('availability', availability);
  fixture.componentRef.setInput('seatsLeft', seatsLeft);
  fixture.componentRef.setInput('capacity', 8);
  fixture.componentRef.setInput('showCapacity', showCapacity);
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  return {
    text: element.querySelector('.text')?.textContent,
    rings: element.querySelectorAll('.rings i').length,
    taken: element.querySelectorAll('.rings i.taken').length,
    hidden: element.querySelector('.rings')?.getAttribute('aria-hidden'),
  };
}

describe('SeatIndicator (G4)', () => {
  it('says the seats in words and repeats them in rings hidden from assistive technology', async () => {
    expect(await render('AVAILABLE', 3)).toEqual({ text: '3 seats left', rings: 8, taken: 5, hidden: 'true' });
  });

  it.each([
    ['AVAILABLE', 1, '1 seat left'],
    ['FULL', 0, 'Full'],
    ['CANCELLED', 8, 'Cancelled'],
  ] as const)('%s with %i left reads "%s"', async (availability, left, text) => {
    expect((await render(availability, left)).text).toBe(text);
  });

  it('adds the capacity on the class page', async () => {
    expect((await render('AVAILABLE', 3, true)).text).toBe('3 seats left of 8');
  });
});
