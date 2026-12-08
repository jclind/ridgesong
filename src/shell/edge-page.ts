/**
 * The top edge check page: what the phone reports about the top of the screen, a ruler
 * to read the blur's reach from, and a switch between the ways of keeping clear of it.
 * It is for checking a phone by eye, opened from the Home Screen. It saves nothing.
 */
import { TOP_BANDS, TOP_EDGES } from './edge';
import type { TopEdge, TopEdgeControl } from './edge';

const NAMES: { readonly [Mode in TopEdge]: string } = { bar: 'Bar', frame: 'Frame', cover: 'Covered', off: 'Off' };
const NOTES: { readonly [Mode in TopEdge]: string } = {
  bar: 'A real strip of paper is fixed over the band. iOS should take it for a bar, paint the clock to match, and stop blurring.',
  frame: 'The page never scrolls. The screen scrolls in its own box below the band, so nothing passes under the clock.',
  cover: 'The first try: a painted strip over the band. iOS does not find it, so what scrolls under still blurs.',
  off: 'The screen starts at the safe area, as it did before.',
};

/** The ruler's rows: each is 12 px tall and says how far its top is from the top of the screen. */
const RULER_ROWS = 18;
const RULER_STEP = 12;

/** What the page reads from the window. */
export interface EdgeReadings {
  /** The safe area at the top, in px. */
  safeTop(): number;
  /** The page's height and the whole screen's, in px. */
  heights(): { readonly page: number; readonly screen: number };
  /** How far the page's visible part has moved from its layout, in px: 0 unless the page is zoomed or a keyboard is up. */
  viewOffset(): number;
  /** Where the box of an element fixed at `top: 0` starts, in the page's own px. */
  fixedTop(): number;
  /** Calls `change` when any reading may have changed. Returns the way to stop. */
  watch(change: () => void): () => void;
}

export interface EdgePageOptions {
  readonly doc: Document;
  readonly control: TopEdgeControl;
  readonly readings: EdgeReadings;
  /** A mode and a band from the address, so a check can open the page in a known state. */
  readonly ask?: { readonly top?: string | undefined; readonly band?: string | undefined };
}

export function edgePage({ doc, control, readings, ask }: EdgePageOptions): { readonly el: HTMLElement; dispose(): void } {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const asked = TOP_EDGES.find((mode) => mode === ask?.top);
  const askedBand = TOP_BANDS.find((band) => String(band) === ask?.band);
  if (asked || askedBand !== undefined) control.set(asked ?? control.mode(), askedBand ?? control.band());

  const page = make('div', 'page edgecheck');
  const back = make('a', 'back', 'Back');
  // The shell rewrites this to wherever the router says home is.
  back.href = '#';
  page.append(back, make('h1', undefined, 'Top edge check'));

  const facts = make('div', 'facts');
  const fact = (label: string) => {
    const tile = make('p', 'fact');
    const value = make('b');
    tile.append(value, make('small', undefined, label));
    facts.append(tile);
    return value;
  };
  const opened = fact('Opened as');
  const safe = fact('Safe area at the top');
  const size = fact('Page height');
  const starts = fact('Page top on screen');
  const fixed = fact('Fixed top: 0 box');
  const offset = fact('Viewport offset');
  const now = fact('Top of the screen');
  page.append(facts);

  const picks: (() => void)[] = [];
  const group = (title: string, id: string, options: readonly { readonly label: string; readonly value: string; pick(): void; on(): boolean }[]) => {
    const heading = make('h2', undefined, title);
    heading.id = id;
    const row = make('div', 'soundrow picks');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-labelledby', id);
    for (const option of options) {
      const button = make('button', 'play', option.label);
      button.type = 'button';
      button.dataset['edge'] = option.value;
      button.addEventListener('click', () => {
        option.pick();
        show();
      });
      picks.push(() => {
        const on = option.on();
        button.setAttribute('aria-pressed', String(on));
        button.classList.toggle('quiet', !on);
      });
      row.append(button);
    }
    const section = make('section');
    section.append(heading, row);
    return section;
  };
  const modes = group(
    'Keeping clear of the blur',
    'edge-mode',
    TOP_EDGES.map((mode) => ({ label: NAMES[mode], value: mode, pick: () => control.set(mode), on: () => control.mode() === mode })),
  );
  // The note keeps room for its longest wording, so picking a way moves nothing below.
  const note = make('p', 'edgenote');
  modes.append(note);
  const bands = group(
    'Band below the safe area, px',
    'edge-band',
    TOP_BANDS.map((band) => ({ label: `${band}`, value: String(band), pick: () => control.set(control.mode(), band), on: () => control.band() === band })),
  );
  const choices = make('div', 'sounds');
  choices.append(modes, bands);
  page.append(choices);

  // The ruler hangs from the true top of the screen. Opened from the Home Screen, a page's
  // top: 0 is the bottom of the clock's area, so the ruler is pulled up by that much. It
  // keeps to the left, clear of the point where iOS looks for a bar, so showing it changes
  // nothing about the way being tested.
  const ruler = make('ol', 'edgeruler');
  ruler.hidden = true;
  ruler.setAttribute('aria-hidden', 'true');
  for (let row = 0; row < RULER_ROWS; row++) ruler.append(make('li', undefined, `${row * RULER_STEP}  sharp?`));
  const rulerButton = make('button', 'play quiet', 'Show the ruler');
  rulerButton.type = 'button';
  rulerButton.dataset['edge'] = 'ruler';
  rulerButton.setAttribute('aria-pressed', 'false');
  rulerButton.addEventListener('click', () => {
    ruler.hidden = !ruler.hidden;
    // The label stays, so the button keeps its size. Pressed says the ruler is showing.
    rulerButton.setAttribute('aria-pressed', String(!ruler.hidden));
    rulerButton.classList.toggle('quiet', ruler.hidden);
  });
  const tools = make('div', 'soundrow edgetools');
  tools.append(rulerButton);
  page.append(make('h2', undefined, 'Ruler'), make('p', 'edgenote short', 'Each row says how far it is from the top of the screen. Scroll, then find the first row that is sharp.'), tools, ruler);

  // Enough rows to scroll, so the top can be watched while lines pass under the clock.
  page.append(make('h2', undefined, 'Lines to scroll'));
  const lines = make('ol', 'edgelines');
  for (let line = 1; line <= 30; line++) lines.append(make('li', undefined, `Line ${line}. Scroll this up under the clock.`));
  page.append(lines);

  function show() {
    const { page: pageHeight, screen } = readings.heights();
    // Opened from the Home Screen the page reaches the bottom of the screen, so what is left
    // over is above it. In a browser tab the browser's own bars take some, and the page cannot tell.
    const pageTop = control.standalone ? Math.max(0, screen - pageHeight) : 0;
    const fixedTop = readings.fixedTop();
    opened.textContent = control.standalone ? 'Home Screen app' : 'Browser tab';
    safe.textContent = `${readings.safeTop()} px`;
    size.textContent = `${pageHeight} of ${screen}`;
    starts.textContent = control.standalone ? `${pageTop} px` : 'Unknown';
    fixed.textContent = `${fixedTop} px`;
    offset.textContent = `${readings.viewOffset()} px`;
    now.textContent = control.mode() === 'off' ? NAMES.off : `${NAMES[control.mode()]}, ${control.band()}`;
    note.textContent = NOTES[control.mode()];
    ruler.style.top = `${-(pageTop + fixedTop)}px`;
    for (const pick of picks) pick();
  }
  show();
  return { el: page, dispose: readings.watch(show) };
}

/** The window's readings. The safe area is read off an element padded by it, the only way a page can see it. */
export function webEdgeReadings(win: Window): EdgeReadings {
  const probe = (css: string, read: (el: HTMLElement) => number) => {
    const el = win.document.createElement('div');
    el.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;${css}`;
    win.document.body.append(el);
    const value = read(el);
    el.remove();
    return Math.round(value);
  };
  return {
    safeTop: () => probe('padding-top:env(safe-area-inset-top)', (el) => parseFloat(win.getComputedStyle(el).paddingTop) || 0),
    heights: () => ({ page: win.innerHeight, screen: win.screen.height }),
    viewOffset: () => Math.round(win.visualViewport?.offsetTop ?? 0),
    fixedTop: () => probe('', (el) => el.getBoundingClientRect().top),
    watch(change) {
      const stop = new AbortController();
      win.addEventListener('resize', change, { signal: stop.signal });
      win.visualViewport?.addEventListener('resize', change, { signal: stop.signal });
      win.visualViewport?.addEventListener('scroll', change, { signal: stop.signal });
      return () => stop.abort();
    },
  };
}
