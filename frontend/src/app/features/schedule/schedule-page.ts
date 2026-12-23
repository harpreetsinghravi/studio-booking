import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, DOCUMENT, ElementRef, Injector, afterNextRender, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { StudioStore } from '../../core/studio/studio-store';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { SeatIndicator } from '../../shared/ui/seat-indicator/seat-indicator';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { telHref } from '../../shared/util/tel-href';
import { ScheduleStore } from './schedule-store';
import { scheduleWeeks } from './schedule-weeks';

/** SCR-01, the public home: upcoming classes by week, with seats left (US-09). Direction A "Paper & Slip". */
@Component({
  selector: 'app-schedule-page',
  imports: [RouterLink, MatButtonModule, SeatIndicator, SlowNotice, EmptyState, ErrorState],
  providers: [ScheduleStore],
  templateUrl: './schedule-page.html',
  styleUrl: './schedule-page.scss',
})
export class SchedulePage {
  protected readonly store = inject(ScheduleStore);
  protected readonly studio = inject(StudioStore);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly telHref = telHref;

  readonly #now = new Date();
  protected readonly weeks = computed(() => scheduleWeeks(this.store.classes(), this.#now));
  protected readonly isEmpty = computed(() => this.store.loaded() && this.store.classes().length === 0);

  constructor() {
    // Back from a class: focus returns to its link. The router puts the scroll position back.
    const { returnTo } = this.store;
    if (returnTo) {
      afterNextRender(() => {
        const link = this.#link(returnTo);
        link?.setAttribute('data-restored-focus', '');
        link?.focus({ preventScroll: true });
      });
    }
  }

  #link(id: string): HTMLElement | null {
    return this.#host.nativeElement.querySelector<HTMLElement>(`li[data-id="${id}"] .title a`);
  }

  /** The retry button goes while loading: the heading stays (WCAG 2.4.3). */
  protected retry(): void {
    this.store.retry();
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  /** Announces what arrived and moves to the first new class (SCR-01). */
  protected async showMore(): Promise<void> {
    const newIds = await this.store.loadMore();
    const added = newIds.length;
    if (added === 0) return;
    void this.#announcer.announce(`${added} more ${added === 1 ? 'class' : 'classes'} loaded`, 'polite');
    afterNextRender(
      () => {
        // Only if focus is still where the press left it: on the button, or nowhere once the button has gone.
        const active = this.#document.activeElement;
        if (active !== this.#document.body && !active?.classList.contains('more-button')) return;
        this.#link(newIds[0])?.focus();
      },
      { injector: this.#injector },
    );
  }
}
