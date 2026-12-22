import { Routes } from '@angular/router';
import { unsavedChangesGuard } from './unsaved-changes-guard';

/** Back-office classes. The list (SCR-11), edit and copy arrive in 1b. */
export const CLASSES_ROUTES: Routes = [
  {
    path: 'new',
    title: 'Create a class',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./class-form-page').then((m) => m.ClassFormPage),
  },
];
