import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink, Scroll } from '@angular/router';
import { filter, take } from 'rxjs';
import { AuthStore } from '../../core/auth/auth-store';
import { Notifier } from '../../core/notifications/notifier';
import { StudioStore } from '../../core/studio/studio-store';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { SeatIndicator } from '../../shared/ui/seat-indicator/seat-indicator';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { telHref } from '../../shared/util/tel-href';
import { ScheduleStore } from './schedule-store';
import { scheduleWeeks } from './schedule-weeks';

export const OUTDATED = 'We couldn’t check for changes, so this list may be out of date.';

/** SCR-01, the public home: upcoming classes by week, with seats left (US-09). Direction A "Paper & Slip". */
@Component({
  selector: 'app-schedule-page',
  imports: [EmailText, RouterLink, MatButtonModule, SeatIndicator, SlowNotice, EmptyState, ErrorState],
  providers: [ScheduleStore],
  templateUrl: './schedule-page.html',
  styleUrl: './schedule-page.scss',
})
export class SchedulePage {
  protected readonly store = inject(ScheduleStore);
  protected readonly studio = inject(StudioStore);
  protected readonly auth = inject(AuthStore);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #injector = inject(Injector);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #notifier = inject(Notifier);
  protected readonly telHref = telHref;
  protected readonly outdatedMessage = OUTDATED;
  /** Reads can outlast the page: nothing is said or moved once it has been left. */
  #left = false;

  readonly #now = new Date();
  protected readonly weeks = computed(() => scheduleWeeks(this.store.classes(), this.#now));
  protected readonly isEmpty = computed(() => this.store.loaded() && this.store.classes().length === 0);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
    if (this.store.restored) void this.#readAgain();

    // Back from a class: focus returns to its link. The router puts the scroll position back.
    const { returnTo, returnTop } = this.store;
    if (returnTo && returnTop !== null) {
      // Classes that have started are gone from above, so the link goes back where it was, after the router's scroll.
      inject(Router)
        .events.pipe(
          filter((event) => event instanceof Scroll),
          take(1),
          takeUntilDestroyed(),
        )
        // A microtask later: `Router.events` hears of it before the router's own scroller does.
        .subscribe(() =>
          queueMicrotask(() => {
            const link = this.#link(returnTo);
            if (link)
              this.#window?.scrollBy({ top: link.getBoundingClientRect().top - returnTop, behavior: 'instant' });
          }),
        );
    }
    if (returnTo) {
      afterNextRender(() => {
        const link = this.#link(returnTo);
        link?.setAttribute('data-restored-focus', '');
        link?.focus({ preventScroll: true });
      });
    }
  }

  get #window(): Window | null {
    return this.#document.defaultView;
  }

  /** The class's link takes its place in the window with it, so that it can be put back there on the way back. */
  protected open(id: string): void {
    this.store.opened(id, this.#link(id)?.getBoundingClientRect().top ?? null);
  }

  async #readAgain(): Promise<void> {
    await this.store.refresh(() => this.#holdPlace());
    if (this.#left) return;
    if (this.store.outdated()) this.#notifier.info(OUTDATED);
  }

  protected checkAgain(): void {
    void this.#readAgain();
  }

  /**
   * Call before the list changes. After the change, the class that has focus, or else the first one in view, is where
   * it was in the window, with focus still on it. If it has gone, the next one that is left takes its place.
   */
  #holdPlace(): void {
    if (this.#left) return;
    const host = this.#host.nativeElement;
    const rows = [...host.querySelectorAll<HTMLElement>('li.row')];
    const active = this.#document.activeElement as HTMLElement | null;
    const focusedRow = rows.findIndex((row) => row.contains(active));
    const at = focusedRow >= 0 ? focusedRow : rows.findIndex((row) => row.getBoundingClientRect().bottom > 0);
    const onNotice = !!active?.closest('.outdated');
    if (at < 0) return;
    // Places in the page, not in the window: a scroll meanwhile (the router's, after Back) is not to be undone.
    const following = rows.slice(at).map((row) => ({ id: row.dataset['id'] ?? '', top: this.#pageTop(row) }));
    afterNextRender(
      () => {
        const kept = following.find(({ id }) => this.#row(id));
        const row = kept && this.#row(kept.id);
        const lost = this.#document.activeElement === this.#document.body;
        if (!row) {
          if (lost && (focusedRow >= 0 || onNotice)) host.querySelector<HTMLElement>('h1')?.focus();
          return;
        }
        if ((this.#window?.scrollY ?? 0) > 0) {
          this.#window?.scrollBy({ top: this.#pageTop(row) - following[0].top, behavior: 'instant' });
        }
        if (!lost) return;
        if (focusedRow >= 0) {
          const same = active?.isConnected && row.contains(active) ? active : this.#link(kept.id);
          same?.focus({ preventScroll: true });
        } else if (onNotice) {
          this.#link(kept.id)?.focus({ preventScroll: true });
        }
      },
      { injector: this.#injector },
    );
  }

  #pageTop(element: HTMLElement): number {
    return element.getBoundingClientRect().top + (this.#window?.scrollY ?? 0);
  }

  #row(id: string): HTMLElement | null {
    return this.#host.nativeElement.querySelector<HTMLElement>(`li[data-id="${id}"]`);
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
    if (this.#left) return;
    const added = newIds.length;
    if (added === 0) {
      this.#afterButtonGone();
      return;
    }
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

  /** Reading the list again can find there is no more: focus on the button that then goes moves to the last class. */
  #afterButtonGone(): void {
    if (this.store.hasMore()) return;
    afterNextRender(
      () => {
        if (this.#document.activeElement !== this.#document.body) return;
        const links = this.#host.nativeElement.querySelectorAll<HTMLElement>('li.row .title a');
        links[links.length - 1]?.focus();
      },
      { injector: this.#injector },
    );
  }
}
