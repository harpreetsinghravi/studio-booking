import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/unsaved/unsaved-changes-guard';

/** Back-office classes: the list (SCR-11, the staff landing), the form (SCR-12) and the roster (SCR-13). */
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
    // The page puts the class's own name in the title once it has loaded.
    path: ':id',
    title: 'Class roster',
    loadComponent: () => import('./roster-page').then((m) => m.RosterPage),
  },
  {
    path: ':id/edit',
    title: 'Edit class',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./class-form-page').then((m) => m.ClassFormPage),
  },
];
