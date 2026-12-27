import { Directive, OnChanges, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import type { IconName } from './icon-name';

/**
 * The only way to name an icon: `<mat-icon [appIcon]="'menu'" />`. MatIcon's own `fontIcon` takes any string, and a
 * name that is not in the delivered font would be drawn as its letters. Always bind it, also a fixed name: a binding
 * does not compile where this directive is not imported.
 */
@Directive({ selector: 'mat-icon[appIcon]' })
export class AppIcon implements OnChanges {
  readonly appIcon = input.required<IconName>();
  readonly #icon = inject(MatIcon);

  // Before MatIcon's host bindings are read, which write the attribute the font's style rule draws from.
  ngOnChanges(): void {
    this.#icon.fontIcon = this.appIcon();
  }
}
