/** Focus `element`, with its start in view: what says how something ended must be read from the top. */
export function focusInView(element: HTMLElement): void {
  element.focus({ preventScroll: true });
  const { top, bottom } = element.getBoundingClientRect();
  const height = element.ownerDocument.documentElement.clientHeight;
  // Where the page scrolls inside an element below a toolbar, what is above that element's edge is out of sight too.
  const edge = topEdge(element);
  if (top < edge || bottom > height) {
    element.scrollIntoView?.({ block: top < edge || bottom - top > height - edge ? 'start' : 'nearest' });
    // "Nearest" counts from the page's scroll padding, which in a short window can push the start out at the top.
    if (element.getBoundingClientRect().top < edge) element.scrollIntoView?.({ block: 'start' });
  }
}

/** Where what can be seen of `element` begins: the window's top, or that of the lowest scrolling element around it. */
function topEdge(element: HTMLElement): number {
  let edge = 0;
  for (let at = element.parentElement; at; at = at.parentElement) {
    const overflow = element.ownerDocument.defaultView?.getComputedStyle(at).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') edge = Math.max(edge, at.getBoundingClientRect().top);
  }
  return edge;
}
