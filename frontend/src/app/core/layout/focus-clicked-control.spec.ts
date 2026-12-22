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
