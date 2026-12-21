import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthStore } from '../auth/auth-store';
import { AppShell } from './app-shell';
import { NAV_ITEMS } from './nav-items';

describe('AppShell', () => {
  async function render(roles: string[]) {
    const user = signal({ id: 'u', email: 'sam@example.com', displayName: 'Sam Lee', roles });
    TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [
        provideRouter([]),
        { provide: AuthStore, useValue: { user, hasRole: (role: string) => roles.includes(role), signOut: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(AppShell);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows admin navigation only to administrators', async () => {
    const element = await render(['ADMIN']);
    const labels = [...element.querySelectorAll('nav[aria-label="Main"] [matListItemTitle]')].map((a) =>
      a.textContent?.trim(),
    );
    // Derived from the nav configuration, so the test holds whichever foundation modules an app keeps.
    expect(labels).toEqual(NAV_ITEMS.map((item) => item.label));
  });

  it('hides admin navigation from other users', async () => {
    const element = await render(['USER']);
    const labels = [...element.querySelectorAll('nav[aria-label="Main"] [matListItemTitle]')].map((a) =>
      a.textContent?.trim(),
    );
    expect(labels).toEqual(NAV_ITEMS.filter((item) => !item.role).map((item) => item.label));
  });

  it('offers a skip link to the main content and shows the signed-in user', async () => {
    const element = await render(['USER']);
    expect(element.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main-content');
    expect(element.querySelector('main#main-content')).not.toBeNull();
    expect(element.textContent).toContain('Sam Lee');
  });
});
