import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { AuthStore } from './core/auth/auth-store';
import { authGuard, guestGuard, homeGuard, roleGuard, staffGuard } from './core/auth/guards';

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
  { path: '', pathMatch: 'full', canActivate: [homeGuard], children: [] },
  {
    // Public site: shell G1.
    path: '',
    loadComponent: () => import('./core/layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: 'sign-in',
        title: 'Sign in',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/sign-in-page').then((m) => m.SignInPage),
      },
      {
        // Not guest-only: a dead link on the set-password page leads here, whoever is signed in.
        path: 'forgot-password',
        title: 'Reset your password',
        loadComponent: () => import('./features/auth/forgot-password-page').then((m) => m.ForgotPasswordPage),
      },
      {
        // The link token travels in the URL fragment (#token=…), never the query string (C-1, ADR-004).
        path: 'set-password',
        title: 'Set your password',
        loadComponent: () => import('./features/auth/set-password-page').then((m) => m.SetPasswordPage),
      },
      {
        path: 'signed-out',
        title: 'Signed out',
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
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Overview',
        loadComponent: () => import('./features/office/office-home-page').then((m) => m.OfficeHomePage),
      },
      {
        path: 'staff',
        canMatch: [roleGuard('ADMIN')],
        loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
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
