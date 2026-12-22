import { Component, inject, provideAppInitializer, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { focusClickedControls } from './focus-clicked-control';

@Component({
  imports: [MatDialogModule],
  template: '<button type="button" mat-dialog-close>Close</button>',
})
class TestDialog {}

@Component({
  template: `
    @if (hasOpener()) {
      <button type="button" class="opener" (click)="open()"><span class="label">Open</span></button>
    }
  `,
})
class Host {
  readonly dialog = inject(MatDialog);
  readonly hasOpener = signal(true);
  ref?: MatDialogRef<TestDialog>;

  open(): void {
    this.ref = this.dialog.open(TestDialog);
  }
}

@Component({
  template: `
    <form (submit)="$event.preventDefault()">
      <input />
      <button type="submit" class="submit">Save</button>
      <button type="button" class="other">Other</button>
    </form>
    <button type="submit" class="outside">Outside</button>
  `,
})
class FormHost {}

// jsdom behaves like Safari here: click() does not move focus.
describe('focusClickedControls', () => {
  let fixture: ComponentFixture<Host>;
  const query = (selector: string) => document.querySelector(selector) as HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideAppInitializer(focusClickedControls)] });
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
  });

  async function close(): Promise<void> {
    fixture.componentInstance.ref?.close();
    await fixture.whenStable();
  }

  it.each(['.opener', '.label'])('returns focus to the control after a click on %s', async (target) => {
    query(target).click();
    await fixture.whenStable();

    await close();
    await vi.waitFor(() => expect(document.activeElement).toBe(query('.opener')));
  });

  it('leaves focus on the page when the control is gone', async () => {
    query('.opener').click();
    fixture.componentInstance.hasOpener.set(false);
    await fixture.whenStable();

    await close();
    await vi.waitFor(() => expect(document.querySelector('mat-dialog-container')).toBeNull());
    expect(document.activeElement).toBe(document.body);
  });
});

describe('focusClickedControls and Enter in a form', () => {
  let root: HTMLElement;
  const query = (selector: string) => root.querySelector(selector) as HTMLElement;
  const click = (selector: string, detail: number) =>
    query(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideAppInitializer(focusClickedControls)] });
    const fixture = TestBed.createComponent(FormHost);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    await fixture.whenStable();
    query('input').focus();
  });

  it('leaves focus in the field on the click the browser fires for Enter', () => {
    click('.submit', 0);
    expect(document.activeElement).toBe(query('input'));
  });

  it.each([
    ['a pointer press of the submit button', '.submit', 1],
    ['a scripted click on another button of the form', '.other', 0],
    ['a scripted click on a submit button outside a form', '.outside', 0],
  ])('focuses the control after %s', (_case, selector, detail) => {
    click(selector, detail);
    expect(document.activeElement).toBe(query(selector));
  });

  it('focuses the submit button on a scripted click made from outside its form', () => {
    query('.outside').focus();
    click('.submit', 0);
    expect(document.activeElement).toBe(query('.submit'));
  });
});
