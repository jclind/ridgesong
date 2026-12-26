/**
 * The top of the screen when the app is opened from an iPhone's Home Screen.
 *
 * Since iOS 26 the system blurs what a page scrolls up under the clock (the top scroll
 * pocket), and the blur reaches a little past it into the page (WebKit bug 301994). A page
 * has no switch for it. WebKit does have a rule that hides it: when a fixed or sticky
 * element lies across the top of the page, WebKit takes it for the page's own bar, paints
 * the clock's area in the bar's color, and hides the pocket.
 *
 * WebKit looks for the bar at one point, 4 px below the middle of the page's top edge. The
 * element there, or one it sits inside, has to be fixed or sticky, at least nine tenths of
 * the page wide, and have a background or a child. A hit on a `::before` box counts as a
 * hit on its host element, so a painted strip is never found. WebKit's source:
 * `LocalFrameView::fixedContainerEdges` finds the bar, `HitTestResult::setInnerNonSharedNode`
 * swaps a pseudo-element for its host, and `-[WKWebView _shouldHideTopScrollPocket]` hides
 * the pocket once the clock's area is painted.
 *
 * In a browser tab the browser draws its own top, and the app leaves it alone.
 */

/**
 * `bar`: a real fixed strip of paper over the band, `#topbar` in `index.html`, for WebKit to find.
 * `frame`: the page never scrolls, and each screen scrolls inside its own box below the band.
 * `cover`: the first try, a painted strip over the band, which WebKit does not find. Kept to compare.
 * `off`: the screen starts at the safe area, as before.
 */
export type TopEdge = 'bar' | 'frame' | 'cover' | 'off';

export const TOP_EDGES: readonly TopEdge[] = ['bar', 'frame', 'cover', 'off'];

/**
 * How far below the safe area the screen starts, in px. One report on the bug measured the
 * blur 20 px past it. Home, the course, the songbook, and You ignore it and start at the safe
 * area: `src/app.css` says why.
 */
export const TOP_BAND = 24;

/** The bands the check page offers, in px. With a bar in place the blur may be gone, and 0 tests that. */
export const TOP_BANDS: readonly number[] = [0, 12, 24, 40];

/** What the app does at the top without being told: a bar from the Home Screen, nothing in a browser tab. */
export const topEdgeFor = (standalone: boolean): TopEdge => (standalone ? 'bar' : 'off');

/** The part of the page's root element this file writes to. */
export interface EdgeRoot {
  readonly dataset: { [name: string]: string | undefined };
  readonly style: { setProperty(name: string, value: string): void };
}

export interface TopEdgeControl {
  /** Whether the app was opened from the Home Screen. */
  readonly standalone: boolean;
  mode(): TopEdge;
  band(): number;
  /** Changes the top for as long as the page stays open. With no band named, the band stays. */
  set(mode: TopEdge, band?: number): void;
}

/** Stamps the root element with how the top is kept, which is what the stylesheet's rules read. */
export function startTopEdge(root: EdgeRoot, standalone: boolean): TopEdgeControl {
  let mode = topEdgeFor(standalone);
  let band = TOP_BAND;
  const write = () => {
    root.dataset['top'] = mode;
    root.style.setProperty('--top-band', `${band}px`);
  };
  write();
  return {
    standalone,
    mode: () => mode,
    band: () => band,
    set(next, nextBand = band) {
      mode = next;
      band = nextBand;
      write();
    },
  };
}

/** Whether this window was opened from the Home Screen. iOS says so in one of two ways, depending on its version. */
export function webStandalone(win: Window): boolean {
  const viaNavigator = (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return viaNavigator || win.matchMedia('(display-mode: standalone)').matches;
}

/**
 * The bottom of the screen, under the lesson's answer sheet.
 *
 * In iPhone Safari since iOS 26 the page ends at the top of the floating toolbar, and iOS
 * paints the strip around the toolbar itself. It uses the color of a fixed element across
 * the bottom of the page, found by the same test as the top's bar, 4 px above the middle
 * of the bottom edge. WebKit runs that test only when a fixed element is added or removed,
 * or the toolbar changes size, and keeps the color until the next time. A color that
 * changes on an element already there is never seen.
 *
 * `card`: the sheet floats inside the screen, inset from its sides and bottom, and is not
 * fixed. Nothing fixed sits across the bottom, so the strip is always the page's paper.
 * `edge`: the first try, kept to compare. The sheet is fixed to the bottom and its color
 * runs to the edge. A fixed strip, `.edge12`, carries the color from the sheet's first
 * frame, and the screen swaps in a new one when the color changes, so WebKit reads again.
 */
export type SheetEdge = 'card' | 'edge';

/** The sheet the address asks for: `?sheet=edge` before the `#`, and the card otherwise. */
export const sheetEdgeFor = (search: string): SheetEdge => (new URLSearchParams(search).get('sheet') === 'edge' ? 'edge' : 'card');
