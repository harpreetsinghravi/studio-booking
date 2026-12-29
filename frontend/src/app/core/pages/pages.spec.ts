import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthStore } from '../auth/auth-store';
import { ForbiddenPage } from './forbidden-page';
import { NotFoundPage } from './not-found-page';
import { SignedOutPage } from './signed-out-page';
import { UnavailablePage } from './unavailable-page';
import { StudioStore } from '../studio/studio-store';

function auth(staff: boolean) {
  return {
    endedDuringAction: signal(false),
    passwordDoubted: signal(false),
    isStaff: signal(staff),
    homeUrl: signal(staff ? '/office' : '/'),
  };
}

async function render<T>(component: new () => T, staff = false) {
  TestBed.configureTestingModule({
    imports: [component],
    providers: [provideRouter([]), { provide: AuthStore, useValue: auth(staff) }],
  });
  const fixture = TestBed.createComponent(component);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}
import { ClosureResult } from '../auth/closure-result';
import { closedAccountGuard } from '../auth/guards';
import { AccountClosedPage } from './account-closed-page';

describe('system pages (SCR-17)', () => {
  it('says access is refused to a customer, with the staff reason and a way back (AC-02.5)', async () => {
    const { element } = await render(ForbiddenPage);
    expect(element.querySelector('h1')?.textContent).toBe('You don’t have access to this page');
    expect(element.textContent).toContain('This page is for studio staff.');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/');
  });

  it('tells a teacher on an admin page that it is for the studio owner (AC-03.6)', async () => {
    const { element } = await render(ForbiddenPage, true);
    expect(element.textContent).toContain('This page is for the studio owner.');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/office');
  });

  it('shows not found with a way back for staff', async () => {
    const { element } = await render(NotFoundPage, true);
    expect(element.querySelector('h1')?.textContent).toBe('We can’t find that page');
    expect(element.querySelector('a')?.textContent).toContain('Back to overview');
  });

  it('sends a visitor who is lost to the schedule', async () => {
    const { element } = await render(NotFoundPage);
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/');
  });

  it.each([
    [false, 'For your security we signed you out. Sign in again to carry on where you left off.'],
    [true, 'For your security we signed you out. Sign in to see whether it went through.'],
  ])('says after a session that ended during an action (%s) what to do next (SCR-17)', async (during, message) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthStore, useValue: { endedDuringAction: signal(during), passwordDoubted: signal(false) } },
      ],
    });
    const fixture = TestBed.createComponent(SignedOutPage);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(message);
  });

  it('says which password to try where a change of it was not answered for', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthStore, useValue: { endedDuringAction: signal(true), passwordDoubted: signal(true) } },
      ],
    });
    const fixture = TestBed.createComponent(SignedOutPage);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'we couldn’t confirm whether your password was changed. Sign in with your new password. If it’s refused, use your old one.',
    );
  });

  it('offers to sign in again and return to the same page, only for a same-site path', async () => {
    const { fixture, element } = await render(SignedOutPage);
    fixture.componentRef.setInput('return', '/office/staff');
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toBe('You’ve been signed out');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/sign-in?return=%2Foffice%2Fstaff');

    fixture.componentRef.setInput('return', 'https://evil.example');
    await fixture.whenStable();
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/sign-in');
  });

  it.each([
    ['error', 'Something went wrong on our side', 'call the studio on (212) 555-0147'],
    ['offline', 'You’re offline', 'Check your connection'],
  ])('offers to try again when the session check failed: %s (F-12)', async (outage, heading, text) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStore, useValue: { outage: signal(outage) } },
        { provide: StudioStore, useValue: { details: signal({ phone: '(212) 555-0147' }) } },
      ],
    });
    const fixture = TestBed.createComponent(UnavailablePage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toBe(heading);
    expect(element.textContent).toContain(text);
    expect(element.querySelector('button')?.textContent).toContain('Try again');
  });
});

describe('AccountClosedPage (SCR-09, AC-37.1)', () => {
  function render(outcome: 'closed' | 'unsure' | null) {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const result = TestBed.inject(ClosureResult);
    result.set(outcome);
    const fixture = TestBed.createComponent(AccountClosedPage);
    fixture.detectChanges();
    return { fixture, result, text: fixture.nativeElement.textContent as string };
  }

  it('says that the account is closed, with no name or address, and forgets that when left', () => {
    const { fixture, result, text } = render('closed');
    expect(text).toContain('Your account is closed');
    expect(text).not.toContain('@');
    fixture.destroy();
    expect(result.outcome()).toBeNull();
  });

  it('claims neither way where the answer was lost, and offers signing in', () => {
    const { text } = render('unsure');
    expect(text).toContain('We’re not sure your account was closed');
    expect(text).not.toContain('We’ve erased');
    expect(text).toContain('Sign in');
  });

  it('is only for who has just closed: anyone else is shown the schedule', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const guard = () => TestBed.runInInjectionContext(() => closedAccountGuard({} as never, {} as never));
    expect(String(guard())).toBe('/');
    TestBed.inject(ClosureResult).set('closed');
    expect(guard()).toBe(true);
  });
});
