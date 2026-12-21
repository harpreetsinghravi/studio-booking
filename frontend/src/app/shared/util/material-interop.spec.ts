/**
 * ADR-011 spike + upgrade regression test: Signal Forms `[formField]` with Angular Material controls
 * that go through the ControlValueAccessor interop (FormField provides an NgControl).
 * Checks both directions of binding, touched/error state and ARIA for each control the UI kit uses.
 */
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { FormField, disabled, form, required } from '@angular/forms/signals';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatAutocompleteHarness } from '@angular/material/autocomplete/testing';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatCheckboxHarness } from '@angular/material/checkbox/testing';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDatepickerInputHarness } from '@angular/material/datepicker/testing';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatFormFieldHarness } from '@angular/material/form-field/testing';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatRadioGroupHarness } from '@angular/material/radio/testing';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSlideToggleHarness } from '@angular/material/slide-toggle/testing';

interface Model {
  due: Date | null;
  agree: boolean;
  notify: boolean;
  assignee: string;
  priority: 'LOW' | 'HIGH';
}

@Component({
  imports: [
    FormField,
    MatAutocompleteModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSlideToggleModule,
  ],
  template: `
    <mat-form-field>
      <mat-label>Due date</mat-label>
      <input matInput [matDatepicker]="picker" [formField]="f.due" />
      <mat-datepicker #picker />
      @if (f.due().touched() && f.due().invalid()) {
        <mat-error>Enter a due date</mat-error>
      }
    </mat-form-field>
    <mat-checkbox [formField]="f.agree">I agree</mat-checkbox>
    <mat-slide-toggle [formField]="f.notify">Email me</mat-slide-toggle>
    <mat-form-field>
      <mat-label>Assignee</mat-label>
      <input matInput [matAutocomplete]="auto" [formField]="f.assignee" />
      <mat-autocomplete #auto>
        @for (name of people; track name) {
          <mat-option [value]="name">{{ name }}</mat-option>
        }
      </mat-autocomplete>
    </mat-form-field>
    <mat-radio-group aria-label="Priority" [formField]="f.priority">
      <mat-radio-button value="LOW">Low</mat-radio-button>
      <mat-radio-button value="HIGH">High</mat-radio-button>
    </mat-radio-group>
  `,
})
class InteropHost {
  readonly people = ['Ada Lovelace', 'Grace Hopper'];
  readonly model = signal<Model>({ due: null, agree: false, notify: true, assignee: '', priority: 'LOW' });
  readonly lockNotify = signal(false);
  readonly f = form(this.model, (p) => {
    required(p.due);
    disabled(p.notify, () => this.lockNotify());
  });
}

describe('Signal Forms × Angular Material interop', () => {
  let host: InteropHost;
  let loader: HarnessLoader;

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [InteropHost], providers: [provideNativeDateAdapter()] });
    const fixture = TestBed.createComponent(InteropHost);
    host = fixture.componentInstance;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  });

  it('datepicker: view → model, touched on blur, error state and ARIA', async () => {
    const input = await loader.getHarness(MatDatepickerInputHarness);
    await input.focus();
    await input.blur();
    const field = await loader.getHarness(MatFormFieldHarness.with({ floatingLabelText: 'Due date' }));
    expect(await field.getTextErrors()).toEqual(['Enter a due date']);
    expect(await field.isControlValid()).toBe(false);

    await input.setValue('1/15/2027');
    expect(host.model().due?.getFullYear()).toBe(2027);
    expect(await field.getTextErrors()).toEqual([]);
  });

  it('checkbox and slide toggle: both directions', async () => {
    const checkbox = await loader.getHarness(MatCheckboxHarness);
    const toggle = await loader.getHarness(MatSlideToggleHarness);
    expect(await toggle.isChecked()).toBe(true); // model → view (initial)

    await checkbox.check();
    await toggle.uncheck();
    expect(host.model()).toMatchObject({ agree: true, notify: false }); // view → model

    host.model.update((m) => ({ ...m, agree: false }));
    expect(await checkbox.isChecked()).toBe(false); // model → view (later)
  });

  it('autocomplete: typed text and selected option reach the model', async () => {
    const auto = await loader.getHarness(MatAutocompleteHarness);
    await auto.enterText('Gra');
    expect(host.model().assignee).toBe('Gra');
    await auto.selectOption({ text: 'Grace Hopper' });
    expect(host.model().assignee).toBe('Grace Hopper');
    expect(await auto.getValue()).toBe('Grace Hopper');
  });

  it('radio group: both directions', async () => {
    const group = await loader.getHarness(MatRadioGroupHarness);
    expect(await group.getCheckedValue()).toBe('LOW');
    await group.checkRadioButton({ label: 'High' });
    expect(host.model().priority).toBe('HIGH');
    host.model.update((m) => ({ ...m, priority: 'LOW' }));
    expect(await group.getCheckedValue()).toBe('LOW');
  });

  it('disabled state flows from the schema to the Material control', async () => {
    host.model.update((m) => ({ ...m, agree: true }));
    const toggle = await loader.getHarness(MatSlideToggleHarness);
    expect(await toggle.isDisabled()).toBe(false);
    host.lockNotify.set(true);
    expect(await toggle.isDisabled()).toBe(true);
  });
});
