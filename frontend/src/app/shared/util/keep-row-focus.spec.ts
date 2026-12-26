import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatTableModule } from '@angular/material/table';
import { keepRowFocus } from './keep-row-focus';

@Component({
  imports: [MatTableModule],
  template: `
    @for (row of rows(); track row) {
      <button type="button" class="card" [id]="'card-' + row">{{ row }}</button>
    }
    <table mat-table [dataSource]="rows()" [trackBy]="same">
      <ng-container matColumnDef="name">
        <td mat-cell *matCellDef="let row">
          <button type="button" [id]="'cell-' + row">{{ row }}</button>
        </td>
      </ng-container>
      <tr mat-row *matRowDef="let row; columns: ['name']"></tr>
    </table>
    <button type="button" id="other">Other</button>
  `,
})
class Host {
  readonly rows = signal(['a', 'b', 'c']);
  protected readonly same = (_: number, row: string) => row;

  constructor() {
    keepRowFocus(this.rows);
  }
}

describe('keepRowFocus', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const focus = (id: string) => document.getElementById(id)?.focus();
    const show = async (...rows: string[]) => {
      fixture.componentInstance.rows.set(rows);
      await fixture.whenStable();
    };
    return { focus, show };
  }

  // Every order, so that whichever row the differ chooses to move, the focused one is among them.
  it.each(['card', 'cell'])('keeps the focus on a %s whose row is moved', async (kind) => {
    const { focus, show } = await render();
    for (const id of ['a', 'b', 'c']) {
      for (const order of ['acb', 'bac', 'bca', 'cab', 'cba', 'abc']) {
        focus(`${kind}-${id}`);
        await show(...order);
        expect(document.activeElement?.id, `${id} in ${order}`).toBe(`${kind}-${id}`);
      }
    }
  });

  it('leaves the focus alone where it is not in a moved row, and when the row has gone', async () => {
    const { focus, show } = await render();
    focus('other');
    await show('c', 'b', 'a');
    expect(document.activeElement?.id).toBe('other');
    focus('cell-a');
    await show('c', 'b');
    expect(document.activeElement).toBe(document.body);
  });
});
