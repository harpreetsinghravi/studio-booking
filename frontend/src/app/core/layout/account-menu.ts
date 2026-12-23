import { Component, input, output } from '@angular/core';
import { MatMenuModule } from '@angular/material/menu';

/**
 * A customer's account menu (navigation.md §2). Material's menu closes on a click outside and when focus leaves, and
 * gives focus back to its button (DI-08).
 */
@Component({
  selector: 'app-account-menu',
  imports: [MatMenuModule],
  template: `
    <button type="button" class="quiet-button" [matMenuTriggerFor]="menu">
      <span class="name">{{ name() }}</span>
      <span class="caret" aria-hidden="true"></span>
    </button>
    <mat-menu #menu="matMenu">
      <button mat-menu-item type="button" (click)="signOut.emit()">Sign out</button>
    </mat-menu>
  `,
  styleUrl: './account-menu.scss',
})
export class AccountMenu {
  readonly name = input.required<string>();
  readonly signOut = output();
}
