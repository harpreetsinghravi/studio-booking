import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StudioStore } from '../../core/studio/studio-store';
import { AccessibilityPage } from './accessibility-page';
import { BookingRulesPage } from './booking-rules-page';
import { PrivacyPage } from './privacy-page';
import { TermsPage } from './terms-page';
import { VisitPage } from './visit-page';

const details = {
  name: 'Fig Street Pottery',
  addressLines: ['41 Fig Street', 'Brooklyn, NY 11201'],
  phone: '(212) 555-0147',
  email: 'hello@example.com',
};

const PAGES = [
  ['Privacy notice', PrivacyPage, true],
  ['Terms of booking', TermsPage, true],
  ['Accessibility statement', AccessibilityPage, true],
  ['Booking rules', BookingRulesPage, false],
  ['Visit', VisitPage, false],
] as const;

async function render(component: Type<unknown>) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: StudioStore, useValue: { details: () => details } }],
  });
  const fixture = TestBed.createComponent(component);
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

describe('content pages (SCR-10)', () => {
  afterEach(() => document.body.replaceChildren());

  it.each(PAGES)('%s has one h1 and a section for every entry of "On this page"', async (title, component, draft) => {
    const { element } = await render(component);
    expect([...element.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([title]);
    const links = [...element.querySelectorAll('nav[aria-label="On this page"] a')];
    // A contents list only where there is enough to find one's way in.
    const all = [...element.querySelectorAll('h2[id]')];
    const headings = all.length >= 5 ? all : [];
    expect(links.map((a) => a.textContent?.trim())).toEqual(headings.map((h) => h.textContent?.trim()));
    expect(links.map((a) => a.getAttribute('href')?.split('#')[1])).toEqual(headings.map((h) => h.id));
    // AC-07.2: the three legal texts, and only they, carry the draft note.
    expect(element.textContent?.includes('This text is a draft awaiting legal review.')).toBe(draft);
  });

  it('moves to a section and closes the handset’s list', async () => {
    const { fixture, element } = await render(PrivacyPage);
    const toggle = element.querySelector<HTMLButtonElement>('nav button') as HTMLButtonElement;
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    element.querySelector<HTMLAnchorElement>('nav a[href="/privacy#cookies"]')?.click();
    await fixture.whenStable();
    expect(document.activeElement?.id).toBe('cookies');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('prints', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { element } = await render(TermsPage);
    element.querySelector<HTMLButtonElement>('.print button')?.click();
    expect(print).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it.each([BookingRulesPage, TermsPage])('says first that online booking isn’t open yet %#', async (component) => {
    const { element } = await render(component);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    const notice = text.indexOf('Online booking isn’t open yet.');
    expect(notice).toBeGreaterThan(-1);
    for (const later of ['You can cancel online', 'On this page', 'Pick a class']) {
      const at = text.indexOf(later);
      if (at > -1) expect(notice).toBeLessThan(at);
    }
  });

  it('says what a clock change does in the words of the day before the class', async () => {
    const { element } = await render(BookingRulesPage);
    expect(element.textContent?.replace(/\s+/g, ' ')).toContain(
      'If the clocks change during those 24 hours, the latest time to cancel is an hour earlier or later on the clock than the class’s start time.',
    );
  });

  it('promises on the visit page only what it gives', async () => {
    const { element } = await render(VisitPage);
    const text = element.textContent?.replace(/\s+/g, ' ');
    expect(element.querySelector('#paying')?.textContent).toBe('Class times and paying');
    expect(text).toContain('To ask how you can pay, call (212) 555-0147.');
  });

  // D-2, R-6, A-04.
  it('states the checks that were made, and no more', async () => {
    const { element } = await render(AccessibilityPage);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).not.toContain('has not been checked with screen reader software');
    expect(text).toContain('NVDA');
    expect(text).toContain('VoiceOver');
    expect(text).toContain('No screen reader user has tried the site');
  });

  // R-7.
  it('lists everything that is kept about staff and visits', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.querySelector('table')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('time of the last sign-in');
    expect(text).toContain('which staff member made or changed');
    expect(text).toContain('the page that linked to it');
  });

  it('gives the studio’s contacts for reporting a barrier, with the reply time', async () => {
    const { element } = await render(AccessibilityPage);
    expect(element.querySelector('a[href="mailto:hello@example.com"]')).not.toBeNull();
    expect(element.textContent).toContain('(212) 555-0147');
    expect(element.textContent).toContain('We reply within 5 business days');
  });
});
