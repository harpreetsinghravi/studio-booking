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
    const headings = [...element.querySelectorAll('h2[id]')];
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

  it('gives the studio’s contacts for reporting a barrier, with the reply time', async () => {
    const { element } = await render(AccessibilityPage);
    expect(element.querySelector('a[href="mailto:hello@example.com"]')).not.toBeNull();
    expect(element.textContent).toContain('(212) 555-0147');
    expect(element.textContent).toContain('We reply within 5 business days');
  });
});
