import { Component, computed, input } from '@angular/core';

export type SeatAvailability = 'AVAILABLE' | 'FULL' | 'CANCELLED';

/**
 * G4 seat indicator: the text always says it ("3 seats left", "Full", "Cancelled"); the rings (one per seat, filled
 * when taken) repeat it for the eye only.
 */
@Component({
  selector: 'app-seat-indicator',
  host: { '[class.full]': 'availability() === "FULL"', '[class.cancelled]': 'availability() === "CANCELLED"' },
  template: `
    @if (rings().length > 0) {
      <span class="rings" aria-hidden="true">
        @for (taken of rings(); track $index) {
          <i [class.taken]="taken"></i>
        }
      </span>
    }
    <span class="text">{{ text() }}</span>
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-2);
    }
    .rings {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    i {
      width: 14px;
      height: 14px;
      box-sizing: border-box;
      border: 2px solid var(--c-ink);
      border-radius: 50%;
    }
    i.taken {
      background: var(--c-ink);
    }
    .text {
      font-weight: 700;
    }
    :host(.full) .text {
      color: var(--c-err);
    }
    :host(.cancelled) .text {
      color: var(--c-ink-muted);
    }
    // Rings are backgrounds and borders: keep them visible when the system replaces colours.
    @media (forced-colors: active) {
      i.taken {
        background: CanvasText;
      }
    }
  `,
})
export class SeatIndicator {
  readonly availability = input.required<SeatAvailability>();
  readonly seatsLeft = input.required<number>();
  readonly capacity = input.required<number>();
  /** "3 seats left of 8" (class page). */
  readonly showCapacity = input(false);

  protected readonly rings = computed(() => {
    if (this.availability() === 'CANCELLED') return [];
    const taken = this.capacity() - this.seatsLeft();
    return Array.from({ length: this.capacity() }, (_, seat) => seat < taken);
  });
  protected readonly text = computed(() => {
    if (this.availability() === 'CANCELLED') return 'Cancelled';
    if (this.availability() === 'FULL') return 'Full';
    const left = this.seatsLeft();
    const text = `${left} ${left === 1 ? 'seat' : 'seats'} left`;
    return this.showCapacity() ? `${text} of ${this.capacity()}` : text;
  });
}
