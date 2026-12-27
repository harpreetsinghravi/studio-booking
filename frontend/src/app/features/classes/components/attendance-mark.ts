import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { AttendanceValue } from '../../../api/types.gen';
import { AppIcon } from '../../../shared/ui/icon/app-icon';

/**
 * SCR-13: one booking's mark as two native radios drawn as a segmented control. A press is saved at once; another choice
 * made meanwhile is taken too. Pressing the mark that is shown chooses it again: the screen may be stale.
 */
@Component({
  selector: 'app-attendance-mark',
  imports: [MatIconModule, AppIcon],
  host: { '(click)': 'secondClick($event)' },
  template: `
    <div class="marks" role="radiogroup" [attr.aria-label]="'Attendance for ' + name()">
      @for (option of options; track option.value) {
        <label class="option">
          <input
            type="radio"
            class="visually-hidden"
            [name]="'attendance-' + bookingId()"
            [value]="option.value"
            [checked]="value() === option.value"
            [attr.aria-label]="option.label"
            (click)="press($event, option.value)"
            (keydown)="key($event, option.value)"
          />
          <span class="segment">
            <mat-icon class="tick" aria-hidden="true" [appIcon]="'check'" />
            <!-- Both take the same room, so that the button is as wide while it saves. -->
            <span class="words" [class.room]="savingInButton()">
              @let saving = savingInButton() && busy() && value() === option.value;
              <span [class.gone]="saving">{{ option.label }}</span>
              <span class="saving" [class.gone]="!saving" aria-hidden="true">{{ saving ? 'Saving…' : '' }}</span>
            </span>
          </span>
        </label>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .marks {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .option {
      position: relative;
      flex: 1 1 auto;
      cursor: pointer;
    }
    .segment {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
      box-sizing: border-box;
      min-height: var(--hit);
      padding: var(--space-1) var(--space-2);
      border: 1px solid var(--c-border-input);
      border-radius: var(--radius-m);
      font-weight: 600;
      white-space: nowrap;
    }
    // Which one is chosen is told by the tick, the fill and the heavier border, not by colour alone.
    .tick {
      width: 1.125rem;
      height: 1.125rem;
      font-size: 1.125rem;
      visibility: hidden;
    }
    // The heavier border is drawn inside: a wider one would move the buttons by a pixel.
    input:checked + .segment {
      border-color: var(--c-ink);
      box-shadow: inset 0 0 0 1px var(--c-ink);
      background: var(--c-surface-2);
      .tick {
        visibility: visible;
      }
    }
    input:focus-visible + .segment {
      outline: var(--focus-width) solid var(--c-focus);
      outline-offset: 2px;
    }
    .words {
      display: grid;
      justify-items: center;
      > *,
      &::after {
        grid-area: 1 / 1;
      }
    }
    .gone {
      visibility: hidden;
    }
    // Room for the longer of the two words, without a second text on the page.
    .room::after {
      content: 'Saving…';
      visibility: hidden;
    }
  `,
})
export class AttendanceMarkControl {
  readonly bookingId = input.required<string>();
  /** The customer's name, which names the group. */
  readonly name = input.required<string>();
  readonly value = input.required<AttendanceValue | null>();
  readonly busy = input(false);
  /** The table says "Saving…" in the pressed button; a card says it beside the name. */
  readonly savingInButton = input(false);
  readonly choose = output<AttendanceValue>();

  protected readonly options = [
    { value: 'ATTENDED', label: 'Attended' },
    { value: 'NO_SHOW', label: 'No-show' },
  ] as const;

  /** The last key was an arrow: it moves through the group, and landing on the shown mark isn't pressing it. */
  #arrowed = false;

  protected press(event: MouseEvent, value: AttendanceValue): void {
    const arrowed = this.#arrowed;
    this.#arrowed = false;
    // An arrow that came back to the shown mark.
    if (arrowed && value === this.value()) return;
    this.choose.emit(value);
  }

  /**
   * The second click of a double click chooses nothing. Told apart on the label: the click Safari passes on to the radio
   * carries no count.
   */
  protected secondClick(event: MouseEvent): void {
    if (event.detail > 1) event.preventDefault();
  }

  protected key(event: KeyboardEvent, value: AttendanceValue): void {
    this.#arrowed = event.key.startsWith('Arrow');
    // A browser makes no click of Space on a radio that is checked already.
    if (event.key === ' ' && value === this.value()) {
      event.preventDefault();
      if (!event.repeat) this.choose.emit(value);
    }
  }
}
