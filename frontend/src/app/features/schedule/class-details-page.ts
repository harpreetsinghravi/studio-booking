import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { DOCUMENT } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/auth/auth-store';
import { toProblem } from '../../core/http/api-error';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorState } from '../../shared/ui/error-state/error-state';
import { SeatIndicator } from '../../shared/ui/seat-indicator/seat-indicator';
import { SlowNotice } from '../../shared/ui/slow-notice/slow-notice';
import { StatusChip } from '../../shared/ui/status-chip/status-chip';
import { SystemMessage } from '../../shared/ui/system-message/system-message';
import { formatPrice } from '../../shared/util/class-format';
import {
  formatStudioDate,
  formatStudioDay,
  formatTimeRange,
  keepTogether,
  studioParts,
} from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import { ClassDetailsStore } from './class-details-store';

/** SCR-02 class details, information state: no booking action until customers exist (US-10). */
@Component({
  selector: 'app-class-details-page',
  imports: [
    RouterLink,
    NgTemplateOutlet,
    MatButtonModule,
    SeatIndicator,
    StatusChip,
    SlowNotice,
    ErrorState,
    SystemMessage,
  ],
  // Only the h1 takes focus without being asked for it, so this remembers whether the person was on it.
  host: { '(focusin)': 'headingHadFocus = isHeading($event)' },
  providers: [ClassDetailsStore],
  templateUrl: './class-details-page.html',
  styleUrl: './class-details-page.scss',
})
export class ClassDetailsPage {
  /** From the route (withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly studio = inject(StudioStore);
  protected readonly auth = inject(AuthStore);
  readonly #title = inject(Title);
  readonly #meta = inject(Meta);
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly telHref = telHref;

  protected readonly resource = inject(ClassDetailsStore).read(this.id);
  protected readonly details = computed(() => (this.resource.hasValue() ? this.resource.value() : null));
  /** AC-10.3: 404 for an unknown id; 400 for an address that cannot be an id at all (an encoded slash). */
  protected readonly notFound = computed(
    () => !!this.resource.error() && [400, 404].includes(this.resource.statusCode() ?? 0),
  );
  protected readonly failed = computed(() => !this.details() && !!this.resource.error() && !this.notFound());
  protected readonly errorReference = computed(() => toProblem(this.resource.error())?.correlationId);

  /** One h1 element in every state, so focus placed on it survives the loading (G1). */
  protected readonly heading = computed(() => {
    if (this.notFound()) return 'Class not found';
    if (this.failed()) return 'We couldn’t load this class';
    return this.details()?.title ?? 'Class details';
  });

  protected readonly view = computed(() => {
    const item = this.details();
    if (!item) return null;
    const cancelled = item.status === 'CANCELLED';
    const day = studioParts(item.startAt);
    const full = item.availability === 'FULL';
    return {
      item,
      cancelled,
      started: item.started,
      full,
      /** No seats are offered any more: the page says why at the top, not only in the card. */
      closed: cancelled || item.started,
      date: keepTogether(formatStudioDay(item.startAt)),
      time: keepTogether(formatTimeRange(item.startAt, item.endAt)),
      day: `, ${day.weekday} ${day.day} ${day.month}`,
      price: item.priceUsd ? formatPrice(item.priceUsd) : null,
      cardHeading: `${item.title}${keepTogether(`, ${day.weekday} ${day.day} ${day.month}`)}`,
      cancelBy: keepTogether(formatStudioDate(item.cancelByIfBookedNow)),
      // "If you book now" says nothing about a class that can't be booked.
      bookable: !cancelled && !item.started && !full,
      paragraphs: item.description.split(/\n\s*\n/).filter((text) => text.trim()),
    };
  });

  /** DI-07: the handset's jump to the card says what is there, not what the (later) button says. */
  protected readonly jumpLabel = computed(() => {
    const view = this.view();
    if (!view) return '';
    const { availability, seatsLeft } = view.item;
    const seats = availability === 'FULL' ? 'Full' : `${seatsLeft} left`;
    return view.price ? `Seats and price: ${seats}, ${view.price}` : `Seats: ${seats}`;
  });

  constructor() {
    const description = this.#meta.getTag('name="description"')?.content;
    let canonical: HTMLLinkElement | undefined;

    // Effect at the boundary: the document's title, description and canonical address follow the class.
    effect(() => {
      const view = this.view();
      const heading = this.heading();
      const studio = this.studio.name();
      if (view) {
        const { item } = view;
        this.#title.setTitle(`${item.title}${view.day} | ${studio}`);
        this.#meta.updateTag({ name: 'description', content: view.paragraphs[0]?.slice(0, 160) ?? item.title });
        canonical ??= this.#document.head.appendChild(this.#document.createElement('link'));
        canonical.rel = 'canonical';
        canonical.href = `${this.#document.location.origin}/classes/${item.id}`;
      } else if (heading !== 'Class details') {
        this.#title.setTitle(`${heading} | ${studio}`);
      }
    });

    // "Class not found" replaces the loading page and its h1: focus that was on it moves to the new one.
    const injector = inject(Injector);
    effect(() => {
      if (!this.notFound()) return;
      afterNextRender(
        () => {
          if (this.headingHadFocus && this.#document.activeElement === this.#document.body) {
            this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
          }
        },
        { injector },
      );
    });

    inject(DestroyRef).onDestroy(() => {
      canonical?.remove();
      if (description) this.#meta.updateTag({ name: 'description', content: description });
    });
  }

  protected headingHadFocus = false;

  protected isHeading(event: Event): boolean {
    return (event.target as HTMLElement).tagName === 'H1';
  }

  protected retry(): void {
    this.resource.reload();
    this.#host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  /** The link keeps its `#seats` href; following it would leave the page (`<base href="/">`). */
  protected jumpToCard(event: Event): void {
    event.preventDefault();
    const card = this.#host.nativeElement.querySelector<HTMLElement>('#seats');
    card?.focus();
    card?.scrollIntoView({ block: 'start' });
  }
}
