import { Routes } from '@angular/router';

export const USERS_ROUTES: Routes = [
  { path: '', title: 'Users', loadComponent: () => import('./user-list-page').then((m) => m.UserListPage) },
  { path: 'new', title: 'Add user', loadComponent: () => import('./user-edit-page').then((m) => m.UserEditPage) },
  { path: ':id', title: 'Edit user', loadComponent: () => import('./user-edit-page').then((m) => m.UserEditPage) },
];
