/**
 * Skip link behaviour: focuses the page's main landmark in place. The link keeps its `#id` href for semantics, but
 * following it would leave the page: with `<base href="/">` the browser resolves `#main` to `/#main`.
 */
export function skipToMain(event: Event): void {
  event.preventDefault();
  document.querySelector<HTMLElement>('main')?.focus();
}
