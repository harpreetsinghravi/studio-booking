import {
  Component,
  DOCUMENT,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';

export interface ContentSection {
  readonly id: string;
  readonly title: string;
}

/**
 * The layout of SCR-10: draft note, title, summary, "On this page" and the sections the page projects
 * (`<section><h2 [id] tabindex="-1">`). The styles are not encapsulated, so that they reach the projected text; every
 * rule starts with the element's own name.
 */
@Component({
  selector: 'app-content-page',
  templateUrl: './content-page.html',
  styleUrl: './content-page.scss',
  encapsulation: ViewEncapsulation.None,
})
export class ContentPage {
  readonly #document = inject(DOCUMENT);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly heading = input.required<string>();
  /** The heading as shown, when it needs a soft hyphen; `heading` stays the accessible name (OI-H7). */
  readonly shownHeading = input<string>();
  /** The page's own address, for links to its sections (the base address is the site's root). */
  readonly path = input.required<string>();
  readonly sections = input.required<readonly ContentSection[]>();
  readonly summary = input<readonly string[]>([]);
  /** The date of a legal text still waiting for review: shows the draft note (AC-07.2). */
  readonly draft = input<string>();

  /** The handset's "On this page" disclosure. */
  protected readonly contentsOpen = signal(false);

  constructor() {
    // A link to a section arrives before the section exists.
    afterNextRender(() => {
      const id = this.#document.location?.hash.slice(1);
      if (id) this.#show(id);
    });
  }

  protected goTo(event: MouseEvent, id: string): void {
    // A modified click opens the address elsewhere, as for any link.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    this.contentsOpen.set(false);
    this.#show(id);
  }

  protected print(): void {
    this.#document.defaultView?.print();
  }

  #show(id: string): void {
    const target = [...this.#host.nativeElement.querySelectorAll<HTMLElement>('h2[id]')].find((h) => h.id === id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'start' });
  }
}
