import { BreakpointObserver } from '@angular/cdk/layout';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthStore } from '../auth/auth-store';
import { UnsavedWork } from '../unsaved/unsaved-work';
import { Notifier } from '../notifications/notifier';
import { StudioStore } from '../studio/studio-store';
import { OfficeShell } from './office-shell';
import { OFFICE_NAV } from './nav-items';
import { PublicShell } from './public-shell';
import { ShellState } from './shell-state';
import { SIGN_OUT_FAILED } from './sign-out';

const studio = {
  name: 'Fig Street Pottery',
  addressLines: ['41 Fig Street', 'Brooklyn, NY 11201'],
  phone: '(212) 555-0147',
  email: 'hello@example.com',
  timeZone: 'America/New_York',
};

function setup(user: { name: string; role: 'ADMIN' | 'TEACHER' | 'CUSTOMER' } | null) {
  const auth = {
    user: signal(user),
    isAuthenticated: signal(user !== null),
    isStaff: signal(user !== null && user.role !== 'CUSTOMER'),
    isCustomer: signal(user?.role === 'CUSTOMER'),
    identityUnread: signal(false),
    hasRole: (role: string) => user?.role === role,
    signOut: vi.fn().mockResolvedValue(undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthStore, useValue: auth },
      { provide: StudioStore, useValue: { name: signal(studio.name), details: signal(studio) } },
    ],
  });
  return auth;
}

/** Follows the skip link; returns whether the browser would still have navigated (it must not: `<base href="/">`). */
function followSkipLink(root: HTMLElement): boolean {
  document.body.append(root);
  return root.querySelector('a.skip-link')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('PublicShell (G1)', () => {
  it('skips to the main content without leaving the page', async () => {
    setup(null);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    expect(followSkipLink(fixture.nativeElement)).toBe(false);
    expect(document.activeElement?.id).toBe('main');
  });

  it('renders skip link, demo notice, header, main and footer in order (FR-07)', async () => {
    setup(null);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const order = [...root.querySelectorAll('a.skip-link, p.demo, header, main, footer')].map(
      (e) => e.tagName + '.' + e.className,
    );
    expect(order).toEqual(['A.skip-link', 'P.demo', 'HEADER.head', 'MAIN.main', 'FOOTER.foot']);
    expect(root.querySelector('.demo')?.textContent).toContain(
      'Demo studio. Classes, teachers and people are sample data.',
    );
    expect(root.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(root.querySelector('main')?.id).toBe('main');
  });

  it('shows Sign in to visitors and the studio contact details in the footer', async () => {
    setup(null);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('nav[aria-label="Main"] .last a')?.textContent).toContain('Sign in');
    const phone = root.querySelector('footer a.nowrap');
    expect(phone?.getAttribute('href')).toBe('tel:2125550147');
    expect(phone?.textContent).toBe('(212) 555-0147');
    expect(root.querySelector('footer a[href="mailto:hello@example.com"]')).not.toBeNull();
    expect(root.querySelector('footer address')?.textContent).toContain('41 Fig Street');
  });

  it('shows Sign out instead when signed in, and signs out to the sign-in page', async () => {
    const auth = setup({ name: 'Olu Adeyemi', role: 'ADMIN' });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('nav .last button');
    expect(button?.textContent).toContain('Sign out');
    button?.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/sign-in', { state: { signedOut: true } });
  });

  // D6: below 860px the open "Menu" holds the name and a plain button, not a menu inside a menu. CSS shows one of the two.
  it('gives a customer a menu under the name, and in the handset list the name with a Sign out button', async () => {
    const auth = setup({ name: 'Ana Ruiz', role: 'CUSTOMER' });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-account-menu .wide')?.textContent).toContain('Ana Ruiz');
    const narrow = root.querySelector('app-account-menu .narrow') as HTMLElement;
    expect(narrow.querySelector('p')?.textContent).toBe('Signed in as Ana Ruiz');
    expect(narrow.querySelector('a')?.getAttribute('href')).toBe('/my/account');
    root.querySelector<HTMLButtonElement>('app-account-menu .wide')?.click();
    await fixture.whenStable();
    const items = [...document.querySelectorAll('.account-panel [role="menuitem"]')];
    expect(items.map((item) => item.textContent?.trim())).toEqual(['My account', 'Sign out']);
    expect(items[0].getAttribute('href')).toBe('/my/account');
    narrow.querySelector('button')?.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('hides the navigation for a staff set-password link (plain header, SCR-07)', async () => {
    setup(null);
    TestBed.inject(ShellState).setPlainHeader(true);
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('header nav')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('header .mark')?.textContent).toContain(
      'Fig Street Pottery',
    );
  });

  it('offers the schedule to everyone and the back office to staff, with a Menu disclosure for handsets', async () => {
    setup({ name: 'Mira Chen', role: 'TEACHER' });
    const fixture = TestBed.createComponent(PublicShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('.nav-link')].map((a) => a.textContent?.trim())).toEqual([
      'Schedule',
      'Booking rules',
      'Visit',
      'Back to classes',
    ]);
    expect([...root.querySelectorAll('footer nav[aria-label="Legal"] a')].map((a) => a.getAttribute('href'))).toEqual([
      '/privacy',
      '/terms',
      '/accessibility',
    ]);
    const toggle = root.querySelector<HTMLButtonElement>('.menu-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    toggle?.click();
    await fixture.whenStable();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    // jsdom applies the desktop styles, where "Menu" is hidden and cannot take focus: watch the call instead.
    const focus = vi.spyOn(toggle as HTMLButtonElement, 'focus');
    root.querySelector('nav')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(focus).toHaveBeenCalled();
  });
});

describe('OfficeShell (G2)', () => {
  const labels = (root: HTMLElement) =>
    [...root.querySelectorAll('nav[aria-label="Back office"] [matListItemTitle]')].map((a) => a.textContent?.trim());

  it('shows the Studio group only to admins (AC-03.6: the item is hidden from teachers)', async () => {
    setup({ name: 'Olu Adeyemi', role: 'ADMIN' });
    const admin = TestBed.createComponent(OfficeShell);
    await admin.whenStable();
    expect(labels(admin.nativeElement)).toEqual(OFFICE_NAV.flatMap((g) => g.items.map((i) => i.label)));
    expect(labels(admin.nativeElement)).toContain('Staff accounts');
  });

  it('hides Staff accounts from a teacher', async () => {
    setup({ name: 'Mira Chen', role: 'TEACHER' });
    const fixture = TestBed.createComponent(OfficeShell);
    await fixture.whenStable();
    expect(labels(fixture.nativeElement)).toEqual(['Classes', 'View schedule']);
  });

  it('shows the signed-in name and role and a Sign out button in the toolbar (DI-04)', async () => {
    const auth = setup({ name: 'Mira Chen', role: 'TEACHER' });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(OfficeShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('header .identity')?.textContent).toBe('Mira Chen, Teacher');
    const signOut = root.querySelector<HTMLButtonElement>('header button.toolbar-button');
    expect(signOut?.textContent).toContain('Sign out');
    signOut?.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/sign-in', { state: { signedOut: true } });
  });

  describe.each([
    ['the desk', false],
    ['a handset', true],
  ])('while nobody can be named, at %s (r3)', (_width, handset) => {
    async function render() {
      const auth = setup({ name: 'Mira Chen', role: 'ADMIN' });
      TestBed.overrideProvider(BreakpointObserver, { useValue: { observe: () => of({ matches: handset }) } });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const fixture = TestBed.createComponent(OfficeShell);
      await fixture.whenStable();
      auth.identityUnread.set(true);
      await fixture.whenStable();
      return { auth, navigate, fixture, root: fixture.nativeElement as HTMLElement };
    }

    it('names nobody and offers no other page, only Sign out', async () => {
      const { auth, fixture, root } = await render();
      expect(root.textContent).not.toContain('Mira Chen');
      expect(root.querySelector('nav')).toBeNull();
      expect([...root.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))).toEqual(['#main-content']);
      expect(root.querySelector('header button.toolbar-button')?.textContent).toContain('Sign out');
      if (handset) expect(root.querySelector('.drawer-signout')?.textContent).toContain('Sign out');
      auth.identityUnread.set(false);
      await fixture.whenStable();
      expect(root.querySelector('header .identity')?.textContent).toBe('Mira Chen, Admin');
      expect(root.querySelector('nav[aria-label="Back office"]')).not.toBeNull();
    });

    it('leaves a page it was found out on for the profile, keeping nothing of its entries', async () => {
      const discard = vi.fn();
      const auth = setup({ name: 'Mira Chen', role: 'ADMIN' });
      TestBed.overrideProvider(BreakpointObserver, { useValue: { observe: () => of({ matches: handset }) } });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      TestBed.inject(UnsavedWork).register({ unsavedChanges: () => 'your new class', discard });
      const fixture = TestBed.createComponent(OfficeShell);
      await fixture.whenStable();
      expect(navigate).not.toHaveBeenCalled();
      auth.identityUnread.set(true);
      await fixture.whenStable();
      expect(discard).toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith('/office/profile');
    });
  });

  it('names each nav group and adds no nested navigation landmark (A-08)', async () => {
    setup({ name: 'Olu Adeyemi', role: 'ADMIN' });
    const fixture = TestBed.createComponent(OfficeShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('nav, [role="navigation"]')).toHaveLength(1);
    const names = [...root.querySelectorAll('nav [role="group"]')].map(
      (group) => root.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent,
    );
    expect(names).toEqual(['Classes', 'Studio', 'Public site']);
  });

  it.each([
    ['nowhere', () => (document.activeElement as HTMLElement | null)?.blur(), '.menu-button'],
    [
      'inside the closed drawer',
      (root: HTMLElement) => root.querySelector<HTMLElement>('nav a')?.focus(),
      '.menu-button',
    ],
    ['on the page', (root: HTMLElement) => root.querySelector<HTMLElement>('main')?.focus(), 'main'],
  ] as const)('after the drawer closes with focus %s, focus ends on %s', async (_where, move, expected) => {
    setup({ name: 'Mira Chen', role: 'TEACHER' });
    TestBed.overrideProvider(BreakpointObserver, { useValue: { observe: () => of({ matches: true }) } });
    const fixture = TestBed.createComponent(OfficeShell);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    move(root);
    fixture.debugElement.query(By.css('mat-sidenav')).triggerEventHandler('closed');

    expect(document.activeElement).toBe(root.querySelector(expected));
  });

  it('has a skip link and a labelled main landmark', async () => {
    setup({ name: 'Mira Chen', role: 'TEACHER' });
    const fixture = TestBed.createComponent(OfficeShell);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main-content');
    expect(root.querySelector('main#main-content')).not.toBeNull();
    expect(followSkipLink(root)).toBe(false);
    expect(document.activeElement?.id).toBe('main-content');
  });
});

describe('Sign out fails (m-7)', () => {
  it.each([
    ['public', PublicShell, 'nav .last button'],
    ['back-office', OfficeShell, 'header button.toolbar-button'],
  ] as const)('the %s shell says so and stays on the page', async (_name, shell, selector) => {
    const auth = setup({ name: 'Mira Chen', role: 'TEACHER' });
    auth.signOut.mockRejectedValue(new Error('offline'));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const notify = vi.spyOn(TestBed.inject(Notifier), 'error').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent<unknown>(shell);
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector)?.click();
    await fixture.whenStable();
    expect(notify).toHaveBeenCalledWith(SIGN_OUT_FAILED);
    expect(navigate).not.toHaveBeenCalled();
  });
});
