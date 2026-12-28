import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/unsaved/unsaved-changes-guard';
import { MyAccountPage } from './my-account-page';

/** `/my/account`, guarded in app.routes. */
export const ACCOUNT_ROUTES: Routes = [
  { path: '', title: 'My account', component: MyAccountPage, canDeactivate: [unsavedChangesGuard] },
];
