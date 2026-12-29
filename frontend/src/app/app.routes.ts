import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { AuthStore } from './core/auth/auth-store';
import {
  authGuard,
  closedAccountGuard,
  closureDoubtGuard,
  customerGuard,
  guestGuard,
  roleGuard,
  sessionReadGuard,
  staffGuard,
} from './core/auth/guards';
import { ClosureResult } from './core/auth/closure-result';

/** Routes follow docs/design/ux/navigation.md §1 (back office under /office, `?return=` after sign-in). */
export const routes: Routes = [
  {
    // The session check failed (server down or offline): say so at the requested URL, so that a reload resumes it.
    path: '**',
    canMatch: [() => inject(AuthStore).outage() !== null],
    loadComponent: () => import('./core/layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: '**',
        // The same words as the page's h1 (WCAG 2.4.2).
        title: () => (inject(AuthStore).outage() === 'offline' ? 'You’re offline' : 'Something went wrong on our side'),
        loadComponent: () => import('./core/pages/unavailable-page').then((m) => m.UnavailablePage),
      },
    ],
  },
  {
    // Public site: shell G1.
    path: '',
    loadComponent: () => import('./core/layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        // SCR-01, the public home: everyone, signed in or not (navigation.md §2).
        path: '',
        pathMatch: 'full',
        title: 'Class schedule',
        loadComponent: () => import('./features/schedule/schedule-page').then((m) => m.SchedulePage),
      },
      {
        // SCR-02. The page replaces the title with the class's own once it has loaded.
        path: 'classes/:id',
        title: 'Class details',
        loadComponent: () => import('./features/schedule/class-details-page').then((m) => m.ClassDetailsPage),
      },
      // SCR-10 and the two content pages that share its layout.
      {
        path: 'privacy',
        title: 'Privacy notice',
        loadComponent: () => import('./features/content/privacy-page').then((m) => m.PrivacyPage),
      },
      {
        path: 'terms',
        title: 'Terms of booking',
        loadComponent: () => import('./features/content/terms-page').then((m) => m.TermsPage),
      },
      {
        path: 'accessibility',
        title: 'Accessibility statement',
        loadComponent: () => import('./features/content/accessibility-page').then((m) => m.AccessibilityPage),
      },
      {
        path: 'booking-rules',
        title: 'Booking rules',
        loadComponent: () => import('./features/content/booking-rules-page').then((m) => m.BookingRulesPage),
      },
      {
        path: 'visit',
        title: 'Visit',
        loadComponent: () => import('./features/content/visit-page').then((m) => m.VisitPage),
      },
      {
        path: 'sign-in',
        title: 'Sign in',
        canActivate: [closureDoubtGuard, guestGuard],
        loadComponent: () => import('./features/auth/sign-in-page').then((m) => m.SignInPage),
      },
      {
        path: 'sign-up',
        title: 'Create an account',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/sign-up-page').then((m) => m.SignUpPage),
      },
      {
        path: 'my/bookings',
        title: 'My bookings',
        canActivate: [authGuard, customerGuard],
        loadComponent: () => import('./features/bookings/my-bookings-page').then((m) => m.MyBookingsPage),
      },
      {
        // SCR-09.
        path: 'my/account',
        canActivate: [authGuard, customerGuard],
        loadChildren: () => import('./features/account/account.routes').then((m) => m.ACCOUNT_ROUTES),
      },
      {
        path: 'account-closed',
        title: () =>
          inject(ClosureResult).outcome() === 'unsure'
            ? 'We’re not sure your account was closed'
            : 'Your account is closed',
        canActivate: [closedAccountGuard],
        loadComponent: () => import('./core/pages/account-closed-page').then((m) => m.AccountClosedPage),
      },
      {
        // Not guest-only: a dead link on the set-password page leads here, whoever is signed in.
        path: 'forgot-password',
        title: 'Reset your password',
        loadComponent: () => import('./features/auth/forgot-password-page').then((m) => m.ForgotPasswordPage),
      },
      {
        // SCR-07: sign-up, reset and staff links. The token travels in the URL fragment (#token=…), never the query
        // string (C-1, ADR-004), and the page takes it out of the address at once.
        path: 'set-password',
        title: 'Set your password',
        loadComponent: () => import('./features/auth/set-password-page').then((m) => m.SetPasswordPage),
      },
      {
        // SCR-05. The token travels in the fragment, and the page takes it out of the address at once.
        path: 'confirm-email',
        title: 'Confirm your new email address',
        loadComponent: () => import('./features/auth/confirm-email-page').then((m) => m.ConfirmEmailPage),
      },
      {
        path: 'signed-out',
        title: 'Signed out',
        canActivate: [closureDoubtGuard],
        loadComponent: () => import('./core/pages/signed-out-page').then((m) => m.SignedOutPage),
      },
      {
        path: 'forbidden',
        title: 'Access refused',
        loadComponent: () => import('./core/pages/forbidden-page').then((m) => m.ForbiddenPage),
      },
    ],
  },
  {
    // Back office: shell G2. Staff only; the API enforces access (FR-81).
    path: 'office',
    loadComponent: () => import('./core/layout/office-shell').then((m) => m.OfficeShell),
    canActivate: [authGuard, staffGuard],
    canActivateChild: [sessionReadGuard],
    children: [
      // The class list is the staff home (navigation.md §2).
      { path: '', pathMatch: 'full', redirectTo: 'classes' },
      {
        path: 'classes',
        loadChildren: () => import('./features/classes/classes.routes').then((m) => m.CLASSES_ROUTES),
      },
      {
        path: 'staff',
        canMatch: [roleGuard('ADMIN')],
        loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
      },
      {
        // SCR-16.
        path: 'profile',
        title: 'Your profile',
        loadComponent: () => import('./features/account/staff-profile-page').then((m) => m.StaffProfilePage),
      },
      {
        path: 'forbidden',
        title: 'Access refused',
        loadComponent: () => import('./core/pages/forbidden-page').then((m) => m.ForbiddenPage),
      },
      {
        path: '**',
        title: 'Page not found',
        loadComponent: () => import('./core/pages/not-found-page').then((m) => m.NotFoundPage),
      },
    ],
  },
  {
    path: '**',
    loadComponent: () => import('./core/layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: '**',
        title: 'Page not found',
        loadComponent: () => import('./core/pages/not-found-page').then((m) => m.NotFoundPage),
      },
    ],
  },
];
