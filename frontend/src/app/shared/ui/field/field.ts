import { Component, ElementRef, afterEveryRender, contentChild, contentChildren, effect, input } from '@angular/core';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS, MatFormFieldDefaultOptions, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

/**
 * Outlined fields whose hint/error area grows with its text, so two-line hints never overlap the next field.
 * Provided here, not app-wide: the token in app.config pulls the whole form field into the initial bundle (+140 kB).
 */
const FIELD_DEFAULTS: MatFormFieldDefaultOptions = { appearance: 'outline', subscriptSizing: 'dynamic' };

/**
 * Form field with a static label above the control (_shared.md G6: visible labels, no placeholder labels).
 * Project a `mat-form-field` without `mat-label` or `mat-hint`, and give its control the `id` passed as `controlId`: the native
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
    @if (hint(); as text) {
      <p class="hint" [id]="controlId() + '-hint'">{{ text }}</p>
    }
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
    // Under the error, not in place of it: Material's own hint gives way to the message just when it is needed.
    .hint {
      margin: var(--space-1) 0 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
      line-height: 1.25rem;
    }
  `,
})
export class Field {
  readonly label = input.required<string>();
  readonly controlId = input.required<string>();
  /** Stays visible under an error. The control names it: `aria-describedby="{controlId}-hint"`. */
  readonly hint = input<string>();
  private readonly control = contentChild(MatInput, { descendants: true, read: ElementRef });
  private readonly matInput = contentChild(MatInput, { descendants: true });

  private readonly suffixes = contentChildren(MatSuffix, { descendants: true, read: ElementRef });

  constructor() {
    // A click in the form field focuses the input. A suffix button (password toggle) must keep the focus it has,
    // or the next Enter submits the form (WCAG 2.4.3, 3.2.2): its clicks stop here, after its own handlers.
    effect((onCleanup) => {
      const elements = this.suffixes().map((suffix) => suffix.nativeElement as HTMLElement);
      const stop = (event: Event) => event.stopPropagation();
      elements.forEach((element) => element.addEventListener('click', stop));
      onCleanup(() => elements.forEach((element) => element.removeEventListener('click', stop)));
    });
    // Material leaves aria-invalid off an empty required input even while it shows its error; G6 requires it.
    afterEveryRender({
      write: () => {
        if (this.matInput()?.errorState) {
          (this.control()?.nativeElement as HTMLElement).setAttribute('aria-invalid', 'true');
        }
      },
    });
  }
}
