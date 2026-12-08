/**
 * The top of the screen when the app is opened from an iPhone's Home Screen.
 *
 * Since iOS 26 the system draws a soft blur under the clock of a Home Screen web app, and
 * the blur reaches past the safe area into the page (WebKit bug 301994, still open on iOS
 * 27.2). A page has no way to turn it off. So the app keeps out of it: the screen starts a
 * band below the safe area, and a strip of paper covers the band, so what scrolls up goes
 * behind the strip and never shows through the blur. Flat paper looks the same blurred.
 *
 * In a browser tab the browser draws its own top, and the app leaves it alone.
 */

/** `cover`: start below the band, with a strip of paper over it. `clear`: start below it, no strip. `off`: neither. */
export type TopEdge = 'cover' | 'clear' | 'off';

export const TOP_EDGES: readonly TopEdge[] = ['cover', 'clear', 'off'];

/** How far past the safe area the screen starts, in px. One report on the bug measured the blur 20 px past it. */
export const TOP_BAND = 24;

/** The bands the check page offers, for finding the blur's real reach on a phone. */
export const TOP_BANDS: readonly number[] = [16, 24, 32, 40];

/** What the app does at the top without being told: keep clear from the Home Screen, nothing in a browser tab. */
export const topEdgeFor = (standalone: boolean): TopEdge => (standalone ? 'cover' : 'off');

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
  /** Changes the top for as long as the page stays open. The stylesheet reads both from the root element. */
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
