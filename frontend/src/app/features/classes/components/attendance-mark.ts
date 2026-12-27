import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { AttendanceValue } from '../../../api/types.gen';
import { AppIcon } from '../../../shared/ui/icon/app-icon';

/**
 * SCR-13: one booking's mark as two native radios drawn as a segmented control. A press is saved at once; while it is on
 * its way the radios stay focusable and take no other press.
 */
@Component({
  selector: 'app-attendance-mark',
  imports: [MatIconModule, AppIcon],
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
            [attr.aria-disabled]="busy() ? 'true' : null"
            (click)="press($event, option.value)"
          />
          <span class="segment">
            <mat-icon class="tick" aria-hidden="true" [appIcon]="'check'" />
            {{ option.label }}
          </span>
        </label>
      }
    </div>
    <!-- Its line is always there, so that nothing moves while a mark is saved. -->
    <p class="saving">{{ busy() ? 'Saving…' : '' }}</p>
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
    .saving {
      min-height: 1.5rem;
      margin: var(--space-1) 0 0;
      line-height: 1.5rem;
    }
  `,
})
export class AttendanceMarkControl {
  readonly bookingId = input.required<string>();
  /** The customer's name, which names the group. */
  readonly name = input.required<string>();
  readonly value = input.required<AttendanceValue | null>();
  readonly busy = input(false);
  readonly choose = output<AttendanceValue>();

  protected readonly options = [
    { value: 'ATTENDED', label: 'Attended' },
    { value: 'NO_SHOW', label: 'No-show' },
  ] as const;

  protected press(event: Event, value: AttendanceValue): void {
    // Cancelling the click leaves the radios as they were.
    if (this.busy()) event.preventDefault();
    else this.choose.emit(value);
  }
}
