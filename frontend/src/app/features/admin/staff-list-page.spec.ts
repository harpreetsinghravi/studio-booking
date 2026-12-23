import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import type { PageStaffAccount, StaffAccount } from '../../api/types.gen';
import { AuthStore } from '../../core/auth/auth-store';
import { Notifier } from '../../core/notifications/notifier';
import { StaffListPage } from './staff-list-page';
import { StaffStore } from './staff-store';

const account = (over: Partial<StaffAccount>): StaffAccount => ({
  id: 'a1',
  name: 'Olu Adeyemi',
  email: 'owner@example.com',
  role: 'ADMIN',
  status: 'ACTIVE',
  createdAt: '2027-01-01T00:00:00Z',
  version: 1,
  ...over,
});

function fakeResource(value: PageStaffAccount | undefined, opts: { loading?: boolean; error?: unknown } = {}) {
  return {
    hasValue: () => value !== undefined,
    value: () => value as PageStaffAccount,
    isLoading: () => opts.loading ?? false,
    error: () => opts.error,
    reload: vi.fn(),
  };
}

const page = (content: StaffAccount[], totalPages = 1): PageStaffAccount => ({
  content,
  page: { number: 0, size: 50, totalElements: content.length, totalPages },
});

async function render(resource: ReturnType<typeof fakeResource>) {
  const open = vi.fn();
  const notifier = { success: vi.fn(), announce: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [StaffListPage],
    providers: [
      { provide: AuthStore, useValue: { user: signal({ id: 'a1' }) } },
      { provide: MatDialog, useValue: { open } },
      { provide: Notifier, useValue: notifier },
    ],
  });
  TestBed.overrideComponent(StaffListPage, {
    set: { providers: [{ provide: StaffStore, useValue: { accounts: resource, page: signal(0) } }] },
  });
  const fixture = TestBed.createComponent(StaffListPage);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement, open, notifier };
}

describe('StaffListPage', () => {
  it('lists staff with role and status text, marking the signed-in admin (AC-03.1)', async () => {
    const { element } = await render(
      fakeResource(
        page([
          account({}),
          account({ id: 'a2', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'INVITED' }),
        ]),
      ),
    );
    const rows = [...element.querySelectorAll('tr[mat-row]')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()),
    );
    expect(rows).toEqual([
      ['Olu Adeyemi (you)', 'owner@example.com', 'Admin', 'Active', 'Change role'],
      [
        'Mira Chen',
        // The help sits under the address, where the column has room for it (D1a-17).
        'mira@example.com Link expired? Deactivate this account and invite them again.',
        'Teacher',
        'Invited',
        'Deactivate',
      ],
    ]);
    expect(element.querySelector('h1')?.textContent).toBe('Staff accounts');
    expect(element.querySelector('.only-me')).toBeNull();
  });

  it('tells the admin what to do about an expired invitation, on invited rows only (OI-B12)', async () => {
    const { element } = await render(
      fakeResource(page([account({}), account({ id: 'a2', name: 'Jo Park', status: 'INVITED' })])),
    );
    const help = element.querySelectorAll('.invite-help');
    expect(help).toHaveLength(1);
    expect(help[0].closest('tr')?.textContent).toContain('Jo Park');
  });

  it('offers a first invitation when the admin is the only staff member (AC-03.7)', async () => {
    const { element } = await render(fakeResource(page([account({})])));
    expect(element.querySelectorAll('tr[mat-row]')).toHaveLength(1);
    expect(element.querySelector('.only-me')?.textContent).toContain(
      'You’re the only staff member. Invite a teacher so they can run their own classes.',
    );
    expect(element.querySelector('.only-me button')?.textContent).toContain('Invite a staff member');
  });

  const staffWithOneGone = () =>
    page([
      account({ id: 'a3', name: 'Ana Gone', email: null, status: 'DEACTIVATED', role: 'TEACHER' }),
      account({ id: 'a2', name: 'Mira Chen', role: 'TEACHER' }),
      account({}),
    ]);
  const shownNames = (element: HTMLElement) =>
    [...element.querySelectorAll('tr[mat-row] .name')].map((name) => name.textContent?.trim());

  it('lists deactivated people last and counts them apart', async () => {
    const { element } = await render(fakeResource(staffWithOneGone()));
    expect(shownNames(element)).toEqual(['Mira Chen', 'Olu Adeyemi', 'Ana Gone']);
    expect(element.textContent).toContain('2 people, 1 deactivated');
  });

  it('keeps the server’s order and total when the page is not the whole list', async () => {
    const result = staffWithOneGone();
    const { element } = await render(
      fakeResource({ ...result, page: { ...result.page, totalElements: 60, totalPages: 2 } }),
    );
    expect(shownNames(element)).toEqual(['Ana Gone', 'Mira Chen', 'Olu Adeyemi']);
    expect(element.textContent).toContain('60 people');
    expect(element.textContent).not.toContain('60 people,');
  });

  it('shows "—" for a missing email (deactivated accounts erase it)', async () => {
    const { element } = await render(
      fakeResource(
        page([
          account({}),
          account({ id: 'a3', name: 'Sam Cole', email: null, status: 'DEACTIVATED', role: 'TEACHER' }),
        ]),
      ),
    );
    expect(element.textContent).toContain('Sam Cole');
    expect(element.textContent).toContain('Deactivated');
    expect(element.textContent).toContain('—');
  });

  it('shows a loading skeleton, hidden from assistive technology', async () => {
    const { element } = await render(fakeResource(undefined, { loading: true }));
    expect(element.querySelector('.skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelector('.results')?.getAttribute('aria-busy')).toBe('true');
    expect(element.querySelector('table')).toBeNull();
  });

  it('shows an error with a retry (never an empty table)', async () => {
    const resource = fakeResource(undefined, { error: new Error('boom') });
    const { element } = await render(resource);
    expect(element.querySelector('app-error-state')?.textContent).toContain('We couldn’t load staff accounts');
    element.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    expect(resource.reload).toHaveBeenCalled();
  });

  it('opens the invite dialog, which announces the outcome itself (AC-03.1)', async () => {
    const { element, open, notifier } = await render(fakeResource(page([account({}), account({ id: 'a2' })])));
    element.querySelector<HTMLButtonElement>('app-page-header button')?.click();
    expect(open).toHaveBeenCalled();
    expect(notifier.success).not.toHaveBeenCalled();
  });

  const names = (element: HTMLElement) =>
    [...element.querySelectorAll('tbody button')].map((button) => button.getAttribute('aria-label'));

  it('offers actions by status, never deactivating yourself (AC-04.4)', async () => {
    const { element } = await render(
      fakeResource(
        page([
          account({}),
          account({ id: 'a2', name: 'Mira Chen', role: 'TEACHER' }),
          account({ id: 'a3', name: 'Sam Cole', email: null, status: 'DEACTIVATED' }),
        ]),
      ),
    );
    expect(names(element)).toEqual([
      'Change role for Olu Adeyemi',
      'Change role for Mira Chen',
      'Deactivate Mira Chen',
    ]);
  });

  it('opens a dialog for the chosen person', async () => {
    const { element, open } = await render(
      fakeResource(page([account({}), account({ id: 'a2', name: 'Mira Chen', role: 'TEACHER' })])),
    );
    element.querySelector<HTMLButtonElement>('[aria-label="Deactivate Mira Chen"]')?.click();
    element.querySelector<HTMLButtonElement>('[aria-label="Change role for Mira Chen"]')?.click();
    expect(open.mock.calls.map(([, config]) => config.data.account.id)).toEqual(['a2', 'a2']);
  });
});
