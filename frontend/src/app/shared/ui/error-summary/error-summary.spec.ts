import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ErrorSummary, ErrorSummaryItem } from './error-summary';

async function render(items: readonly ErrorSummaryItem[]) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(ErrorSummary);
  fixture.componentRef.setInput('items', items);
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

/** What `aria-describedby` hands to a screen reader with the alert's name. */
const description = (alert: HTMLElement) =>
  (alert.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim())
    .join(' ');

describe('ErrorSummary', () => {
  afterEach(() => document.body.replaceChildren());

  // SR-02: without a description, NVDA says "There is a problem" and stops before a plain-text error.
  it.each([
    [{ message: 'Email or password is incorrect' }, 'Email or password is incorrect'],
    [
      { message: 'Mira Chen teaches 1 upcoming class.', link: { route: '/office/classes', text: 'See classes' } },
      'Mira Chen teaches 1 upcoming class. See classes',
    ],
  ])('gives the alert the error as its description (%#)', async (item, expected) => {
    const alert = await render([item]);
    expect(alert.getAttribute('role')).toBe('alert');
    expect(description(alert)).toBe(expected);
  });
});
