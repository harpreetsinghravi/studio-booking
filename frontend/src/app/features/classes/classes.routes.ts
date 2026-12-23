import { Routes } from '@angular/router';
import { unsavedChangesGuard } from './unsaved-changes-guard';

/** Back-office classes. The list (SCR-11), edit and copy arrive in 1b. */
export const CLASSES_ROUTES: Routes = [
  // Until the list exists, its address (the parent of the form's) is the staff home, not an empty page.
  { path: '', pathMatch: 'full', redirectTo: '/office' },
  {
    path: 'new',
    title: 'Create a class',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./class-form-page').then((m) => m.ClassFormPage),
  },
];
