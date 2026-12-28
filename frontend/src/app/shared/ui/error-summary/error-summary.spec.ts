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

  // G-1: exactly one space between the message and its link, whether the message is a link too or not.
  it.each([undefined, 'email'])('sets the link off by one space (message links to: %s)', async (targetId) => {
    const link = { route: '/forgot-password', text: 'reset your password', after: '.' };
    const alert = await render([{ message: 'Try again later, or', targetId, link }]);
    expect(alert.querySelector('li')?.textContent?.trim()).toBe('Try again later, or reset your password.');
  });

  it('takes the focus with its start in view', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ErrorSummary);
    fixture.componentRef.setInput('items', [{ message: 'Enter your name' }]);
    const alert = fixture.nativeElement as HTMLElement;
    document.body.append(alert);
    await fixture.whenStable();
    const scroll = vi.fn();
    alert.scrollIntoView = scroll;
    // Above the window, as WebKit left it (QA Q2).
    alert.getBoundingClientRect = () => ({ top: -109, bottom: -17 }) as DOMRect;
    const focus = vi.spyOn(alert, 'focus');
    fixture.componentInstance.focus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  });

  it('describes each of two summaries on a page by its own errors', async () => {
    const profile = await render([{ message: 'Enter your name' }]);
    profile.remove();
    const fixture = TestBed.createComponent(ErrorSummary);
    fixture.componentRef.setInput('items', [{ message: 'Enter your new password' }]);
    // TestBed removes the earlier root when it creates the next one.
    document.body.append(profile, fixture.nativeElement);
    await fixture.whenStable();
    const password = fixture.nativeElement as HTMLElement;
    expect(description(profile)).toBe('Enter your name');
    expect(description(password)).toBe('Enter your new password');
    expect(password.getAttribute('aria-labelledby')).not.toBe(profile.getAttribute('aria-labelledby'));
  });
});
