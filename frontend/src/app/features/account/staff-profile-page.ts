import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { injectSignOut } from '../../core/layout/sign-out';
import { StudioStore } from '../../core/studio/studio-store';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { focusInView } from '../../shared/util/focus-in-view';
import { RELOAD_PAGE } from '../../shared/util/reload-page';
import { PasswordSection } from './password-section';
import { StaffProfileStore } from './staff-profile-store';

const ROLE = { ADMIN: 'Admin', TEACHER: 'Teacher', CUSTOMER: 'Customer' } as const;

/** SCR-16: who is signed in to the back office, their password, and signing out (US-35). */
@Component({
  selector: 'app-staff-profile-page',
  imports: [PasswordSection, EmailText, MatButtonModule],
  providers: [StaffProfileStore],
  templateUrl: './staff-profile-page.html',
  styleUrls: ['./account-section.scss', './switched.scss', './staff-profile-page.scss'],
})
export class StaffProfilePage {
  protected readonly auth = inject(AuthStore);
  protected readonly studio = inject(StudioStore);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  protected readonly signOut = injectSignOut();
  protected readonly reload = inject(RELOAD_PAGE);

  protected readonly profile = inject(StaffProfileStore).open({
    user: this.auth.user,
    isStaff: this.auth.isStaff,
    refresh: () => this.auth.refresh(),
    clear: () => this.auth.clear(),
  });
  protected readonly forms = computed(() => [this.profile.generation()]);
  protected readonly role = computed(() => {
    const user = this.auth.user();
    return user ? ROLE[user.role] : '';
  });
  private readonly noticeBox = viewChild<ElementRef<HTMLElement>>('noticeBox');

  constructor() {
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (!user) {
          // Signing out on this page leads to sign-in by itself.
          if (!this.auth.signedOutHere()) {
            void this.#router.navigate(['/signed-out'], { queryParams: { return: '/office/profile' } });
          }
        } else if (!this.auth.isStaff()) void this.#router.navigateByUrl('/forbidden', { skipLocationChange: true });
      });
    });
    effect(() => {
      if (!this.profile.switched()) return;
      untracked(() =>
        afterNextRender(
          () => {
            const box = this.noticeBox()?.nativeElement;
            if (box) focusInView(box);
          },
          { injector: this.#injector },
        ),
      );
    });
  }
}
