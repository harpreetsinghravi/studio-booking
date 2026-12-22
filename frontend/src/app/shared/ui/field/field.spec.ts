import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormField, form, required } from '@angular/forms/signals';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputModule } from '@angular/material/input';
import { FieldErrors } from '../../util/field-errors';
import { Field } from './field';

@Component({
  imports: [Field, FormField, MatFormFieldModule, MatInputModule],
  template: `
    <app-field label="Name" controlId="name">
      <mat-form-field>
        <input matInput id="name" [formField]="f.name" [errorStateMatcher]="matcher" />
        <mat-hint>As it appears on the class list.</mat-hint>
        @if (errors.inline(f.name); as message) {
          <mat-error>{{ message }}</mat-error>
        }
      </mat-form-field>
    </app-field>
  `,
})
class Host {
  readonly f = form(signal({ name: '' }), (path) => {
    required(path.name, { message: 'Enter a name' });
  });
  readonly attempted = signal(false);
  readonly errors = new FieldErrors(this.attempted);
  readonly matcher = this.errors.matcher(this.f.name);
}

describe('Field (label above a form field)', () => {
  async function setup() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const input = root.querySelector('input')!;
    const description = () =>
      (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => root.querySelector(`#${id}`)?.textContent?.trim() ?? '')
        .join(' ')
        .trim();
    return { fixture, root, input, description };
  }

  it('names the control with a static label and uses no floating or placeholder label', async () => {
    const { root, input } = await setup();
    const label = root.querySelector<HTMLLabelElement>('app-field > label')!;
    expect(label.textContent).toBe('Name');
    expect(label.control).toBe(input);
    expect(root.querySelector('mat-label')).toBeNull();
    expect(input.hasAttribute('placeholder')).toBe(false);
  });

  it('gives its form field an outline whose hint area grows with the text', async () => {
    const { fixture } = await setup();
    const field = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatFormFieldHarness);
    expect(await field.getAppearance()).toBe('outline');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.mat-mdc-form-field-subscript-dynamic-size'),
    ).not.toBeNull();
  });

  it('keeps the hint, then the "Error:" message, in the accessible description', async () => {
    const { fixture, input, description } = await setup();
    expect(description()).toBe('As it appears on the class list.');

    fixture.componentInstance.attempted.set(true);
    await fixture.whenStable();
    expect(input.getAttribute('aria-invalid')).toBe('true'); // empty and required (A-05)
    expect(description()).toBe('Error: Enter a name');
  });
});

@Component({
  imports: [Field, MatFormFieldModule, MatInputModule],
  template: `
    <form (submit)="$event.preventDefault()">
      <app-field label="Password" controlId="password">
        <mat-form-field>
          <input matInput id="password" />
          <button matSuffix type="button" (click)="toggled.set(!toggled())">Show password</button>
        </mat-form-field>
      </app-field>
    </form>
  `,
})
class WithSuffix {
  readonly toggled = signal(false);
}

describe('Field suffix button (Q2-N04)', () => {
  it('keeps focus on the button that was pressed, so a second Enter does not submit', async () => {
    const fixture = TestBed.createComponent(WithSuffix);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    button.focus();
    button.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.toggled()).toBe(true);
    expect(document.activeElement).toBe(button);
    fixture.nativeElement.remove();
  });
});
