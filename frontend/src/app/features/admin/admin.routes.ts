import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    title: 'Staff accounts',
    loadComponent: () => import('./staff-list-page').then((m) => m.StaffListPage),
  },
];
