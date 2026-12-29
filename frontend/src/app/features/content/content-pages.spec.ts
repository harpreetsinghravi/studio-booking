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
    // OI-H7: a soft hyphen may be in the heading as shown, never in its name.
    const headings1 = [...element.querySelectorAll('h1')];
    expect(headings1.map((h) => h.getAttribute('aria-label') ?? h.textContent)).toEqual([title]);
    expect(headings1.map((h) => h.textContent?.replaceAll('\u00AD', ''))).toEqual([title]);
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

  it.each([BookingRulesPage, TermsPage])('states the waitlist rules as they now work %#', async (component) => {
    const { element } = await render(component);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).not.toContain('isn’t available yet');
    expect(text).toContain('You can cancel online until 24 hours before the class starts.');
    expect(text).toContain('A full class has a waitlist');
    // RULE-09: a seat given late can be cancelled until the waitlist closes.
    expect(text).toMatch(/less than 24 hours before the class, you can cancel it online until the waitlist closes/);
  });

  it('breaks "Accessibility" with a hyphen, only in the heading as shown (OI-H7)', async () => {
    const { element } = await render(AccessibilityPage);
    const heading = element.querySelector('h1');
    expect(heading?.textContent).toBe('Acces\u00ADsi\u00ADbil\u00ADity statement');
    expect(heading?.getAttribute('aria-label')).toBe('Accessibility statement');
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
    // What NVDA has read of My account, and what it hasn't (screen-reader/tests/account.spec.ts).
    expect(text).toContain('in My account, reading the page through, the question before closing an account');
    expect(text).toContain(
      'saving your details, changing your email address or password and downloading your data have not been',
    );
  });

  // What screen-reader/tests reads, and no more: change both together.
  it('lists for NVDA what its tests read, and as unread what they don’t', async () => {
    const { element } = await render(AccessibilityPage);
    const part = (id: string) =>
      element.querySelector(`#${id}`)?.parentElement?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(part('checked')).toContain('Last checked on 29 December 2026');
    for (const read of [
      'asking for a new link after one expired',
      'booking a seat',
      'joining and leaving a waitlist on a class’s page',
      'in My bookings, a booking, cancelling it, and a seat from the waitlist',
      'the list of who is booked on a class with cancelling a customer’s booking',
    ]) {
      expect(part('checked')).toContain(read);
    }
    for (const unread of [
      'cancelling a booking from a class’s page',
      'a place on a waitlist in My bookings, and leaving it there',
      'creating, editing, copying and cancelling a class',
      'showing one teacher’s classes',
      'the waitlist, marking who attended and booking for a customer',
    ]) {
      expect(part('limits')).toContain(unread);
    }
    expect(part('limits')).not.toContain('Booking and cancelling a seat, joining and leaving a waitlist');
  });

  // R-7.
  it('lists everything that is kept about staff and visits', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.querySelector('table')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('time of the last sign-in');
    expect(text).toContain('which staff member made or changed');
    expect(text).toContain('the page that linked to it');
  });

  it('says that bookings are counted, and whom staff see on a cancelled class', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Bookings and waitlist places are also counted, to prevent misuse.');
    expect(text).toContain(
      'once a class has been cancelled, of those who were booked or waiting when it was cancelled.',
    );
  });

  // 3c: the roster shows who waits, staff mark attendance and can book for a customer (US-32, US-33, US-24).
  it('names those waiting, attendance marks and booking by staff, and stays a draft', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('people booked on it and of those on its waitlist');
    expect(text).toContain('whether staff marked you as attended or as a no-show');
    expect(text).not.toContain('Attendance marks aren’t kept yet');
    expect(text).toContain('Staff can also book a class or a waitlist place for you');
    expect(text).toContain('whether you or the studio’s staff did that');
    expect(text).toContain('when staff booked a class or a waitlist place for you or cancelled a booking of yours');
    expect(text).toContain('a booking or waitlist place made or cancelled for a customer, or an attendance mark');
    expect(text).toContain('staff can find your account by your name or email address');
    expect(text).toContain('draft awaiting legal review');
  });

  // 4a: correcting, downloading and closing are on My account; the email address still isn't.
  it('says what My account does, what closing does, and what is logged and kept', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).not.toContain('The site can’t yet do these for you');
    expect(element.querySelector('a[href="/my/account"]')).not.toBeNull();
    expect(text).toContain('Closing asks for your password.');
    expect(text).toContain('The download is a JSON file');
    expect(text).toContain('change your email address and password, download a copy');
    expect(text).toContain('takes over only when you use the link we send to it, within 24 hours');
    expect(text).not.toContain('can’t yet change your email');
    expect(text).toContain('when staff cancelled a class, by the staff member’s number');
    expect(text).toContain('A list of closed accounts');
    // What is stored but not in the download is named, with how to get it.
    expect(text).toContain('Also stored but not in the file: whether you or the studio’s staff made a waitlist place');
    expect(text).toContain('when you last booked and, if we have warned you that your account is going unused');
    expect(text).toContain('You can ask for them by email.');
    expect(text).toContain('confirmed your email address, when you last signed in, when you last booked');
    // Closing: what goes at once, and what is kept for the last emails.
    expect(text).toContain(
      'erased from your account straight away. We keep your name and email address only until our last emails',
    );
    expect(text).toContain('when you sign out or close your account');
    expect(text).not.toContain('Email or call the studio for that');
    expect(text).toContain('you’re taken off any waitlists');
  });

  it('says in the terms how an account is closed', async () => {
    const { element } = await render(TermsPage);
    const text = element.querySelector('#closing')?.parentElement?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('You can close your account at any time on My account, with your password.');
    expect(text).toContain('even inside 24 hours');
    expect(text).toContain(
      'erased from your account straight away. We keep your name and email address only until our last emails',
    );
    expect(text).toContain('you’re taken off any waitlists');
    expect(element.textContent).toContain('Draft of 29 December 2026');
  });

  it('gives the studio’s contacts for reporting a barrier, with the reply time', async () => {
    const { element } = await render(AccessibilityPage);
    expect(element.querySelector('a[href="mailto:hello@example.com"]')).not.toBeNull();
    expect(element.textContent).toContain('(212) 555-0147');
    expect(element.textContent).toContain('We reply within 5 business days');
  });

  it('gives the privacy notice every section it must have, and its effective date (AC-40.1)', async () => {
    const { element } = await render(PrivacyPage);
    expect([...element.querySelectorAll('h2[id]')].map((h) => h.id)).toEqual([
      'who',
      'collect',
      'retention',
      'receives',
      'tracking',
      'cookies',
      'rights',
      'dnt',
      'changes',
      'adults',
    ]);
    expect(element.textContent).toContain('Effective date: 29 December 2026.');
  });

  it('states the retention periods and when they are applied (AC-40.2)', async () => {
    const { element } = await render(PrivacyPage);
    const text = element.querySelector('#retention')?.parentElement?.textContent?.replace(/\s+/g, ' ') ?? '';
    for (const period of [
      '24 months after the class, then anonymized',
      'customer sign-ups for which no password was ever chosen: deleted 7 days after the latest sign-up',
      'customer accounts: deleted after about 24 months without a sign-in or booking, after an email that warns you 30 days before',
      'If unusually many class records or unfinished sign-ups are due at once, the job leaves them for a person to check first.',
      'Unused accounts over the day’s limit follow on the next days. Either way, it can then take longer.',
      'email records: 30 days',
      // Only what is true: nothing deletes logs or backups by age yet (OI-R8).
      'The job doesn’t delete server logs or backups, and nothing else yet deletes them because of their age.',
      'only the newest 14 are kept, however old they are',
      'can still be in a backup until that backup is removed',
      'once a day, at 3:00 AM New York time',
    ]) {
      expect(text).toContain(period);
    }
    expect(element.textContent).not.toContain('switched on');
    expect(text).not.toContain('backups: 30 days');
    const logs = [...element.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('Server logs'));
    expect(logs?.querySelector('[data-label="How long"]')?.textContent).toContain('No set time yet');
  });

  it('states the terms of booking (AC-40.3)', async () => {
    const { element } = await render(TermsPage);
    const text = element.textContent?.replace(/\s+/g, ' ') ?? '';
    for (const part of [
      'Booking online costs nothing',
      'paid at the studio',
      'one seat in a class',
      'until 24 hours before the class starts',
      'until Fri 15 Jan 2027 at 10:00 AM EST',
      'phoning the studio',
      'no fee for a late cancellation',
      'closes 2 hours before',
      'If the studio cancels',
      'no separate cooling-off period',
    ]) {
      expect(text).toContain(part);
    }
    expect(text.toLowerCase()).not.toContain('void where prohibited');
  });
});
