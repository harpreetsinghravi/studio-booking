import { focusInView } from './focus-in-view';

/** jsdom lays nothing out: the window's height and the element's box are said here. */
function element(boxes: { top: number; bottom: number }[]) {
  const target = document.createElement('div');
  target.tabIndex = -1;
  document.body.append(target);
  let read = 0;
  target.getBoundingClientRect = () => boxes[Math.min(read++, boxes.length - 1)] as DOMRect;
  const scroll = vi.fn();
  target.scrollIntoView = scroll;
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(256);
  return { target, scroll };
}

describe('focusInView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('moves nothing where the whole of it is in view', () => {
    const { target, scroll } = element([{ top: 20, bottom: 200 }]);
    focusInView(target);
    expect(document.activeElement).toBe(target);
    expect(scroll).not.toHaveBeenCalled();
  });

  it('goes to the start where scrolling to the nearest edge left the start above the window', () => {
    const { target, scroll } = element([
      { top: 150, bottom: 350 },
      { top: -88, bottom: 112 },
    ]);
    focusInView(target);
    expect(scroll.mock.calls).toEqual([[{ block: 'nearest' }], [{ block: 'start' }]]);
  });
});
