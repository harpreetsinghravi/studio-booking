import { Routes } from '@angular/router';
import { unsavedChangesGuard } from './unsaved-changes-guard';

/** Back-office classes: the list (SCR-11, the staff landing) and the form (SCR-12). */
export const CLASSES_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Classes',
    loadComponent: () => import('./class-list-page').then((m) => m.ClassListPage),
  },
  {
    path: 'new',
    title: 'Create a class',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./class-form-page').then((m) => m.ClassFormPage),
  },
  {
    path: ':id/edit',
    title: 'Edit class',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./class-form-page').then((m) => m.ClassFormPage),
  },
];
