import { Component, input, output } from '@angular/core';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink, RouterLinkActive } from '@angular/router';

/**
 * A customer's account menu (navigation.md §2). Material's menu closes on a click outside and when focus leaves, and
 * gives focus back to its button (DI-08). On handsets it sits in the open "Menu", which already is one, so there it is
 * the name and a plain button (D6); CSS shows one of the two.
 */
@Component({
  selector: 'app-account-menu',
  imports: [MatMenuModule, RouterLink, RouterLinkActive],
  template: `
    <button type="button" class="quiet-button wide" [class.current]="account.isActive" [matMenuTriggerFor]="menu">
      <span class="name">{{ name() }}</span>
      <span class="caret" aria-hidden="true"></span>
    </button>
    <mat-menu #menu="matMenu" class="account-panel" xPosition="before">
      <a mat-menu-item routerLink="/my/account" [attr.aria-current]="account.isActive ? 'page' : null">My account</a>
      <button mat-menu-item type="button" (click)="signOut.emit()">Sign out</button>
    </mat-menu>
    <div class="narrow">
      <p class="who">Signed in as {{ name() }}</p>
      <a
        #account="routerLinkActive"
        class="quiet-button account-link"
        routerLink="/my/account"
        routerLinkActive="current"
        ariaCurrentWhenActive="page"
        >My account</a
      >
      <button type="button" class="quiet-button" (click)="signOut.emit()">Sign out</button>
    </div>
  `,
  styleUrl: './account-menu.scss',
})
export class AccountMenu {
  readonly name = input.required<string>();
  readonly signOut = output();
}
