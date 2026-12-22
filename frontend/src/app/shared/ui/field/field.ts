import { Component, input } from '@angular/core';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS, MatFormFieldDefaultOptions } from '@angular/material/form-field';

/**
 * Outlined fields whose hint/error area grows with its text, so two-line hints never overlap the next field.
 * Provided here, not app-wide: the token in app.config pulls the whole form field into the initial bundle (+140 kB).
 */
const FIELD_DEFAULTS: MatFormFieldDefaultOptions = { appearance: 'outline', subscriptSizing: 'dynamic' };

/**
 * Form field with a static label above the control (_shared.md G6: visible labels, no placeholder labels).
 * Project a `mat-form-field` without `mat-label`, and give its control the `id` passed as `controlId`: the native
 * `label[for]` names the control, while the form field keeps hint and error in its accessible description.
 *
 * Usage: <app-field label="Name" controlId="invite-name"><mat-form-field><input matInput id="invite-name" /></mat-form-field></app-field>
 */
@Component({
  selector: 'app-field',
  providers: [{ provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: FIELD_DEFAULTS }],
  template: `
    <label class="label" [for]="controlId()">{{ label() }}</label>
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      // G6 / M1: at least 16px between a field (with its hint or error) and the next one.
      margin-bottom: var(--space-4);
    }
    .label {
      display: block;
      margin-bottom: 6px;
      font: 600 0.875rem/1.25rem var(--font-body);
      color: var(--c-ink);
    }
  `,
})
export class Field {
  readonly label = input.required<string>();
  readonly controlId = input.required<string>();
}
