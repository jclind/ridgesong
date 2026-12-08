/**
 * The top edge check page: what the phone reports about the top of the screen, a ruler
 * to read the blur's reach from, and a switch between the ways of keeping clear of it.
 * It is for checking a phone by eye, opened from the Home Screen. It saves nothing.
 */
import { TOP_BANDS, TOP_EDGES } from './edge';
import type { TopEdge, TopEdgeControl } from './edge';

const NAMES: { readonly [Mode in TopEdge]: string } = { cover: 'Covered', clear: 'Clear', off: 'As before' };
const NOTES: { readonly [Mode in TopEdge]: string } = {
  cover: 'The screen starts below the band, and a strip of paper hides what scrolls up into it.',
  clear: 'The screen starts below the band. What scrolls up still passes under the clock.',
  off: 'The screen starts at the safe area, as it did before this page existed.',
};

/** The ruler's rows: each is 12 px tall and says how far its top is from the top of the screen. */
const RULER_ROWS = 12;
const RULER_STEP = 12;

/** What the page reads from the window. */
export interface EdgeReadings {
  /** The safe area at the top, in px. */
  safeTop(): number;
  /** The page's height and the whole screen's, in px. */
  heights(): { readonly page: number; readonly screen: number };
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
  // Three lines are kept for the note whichever it is, so picking a way moves nothing below.
  const note = make('p', 'edgenote');
  modes.append(note);
  const bands = group(
    'Band below the safe area',
    'edge-band',
    TOP_BANDS.map((band) => ({ label: `${band} px`, value: String(band), pick: () => control.set(control.mode(), band), on: () => control.band() === band })),
  );
  const choices = make('div', 'sounds');
  choices.append(modes, bands);
  page.append(choices);

  // The ruler lies over the very top of the screen, above the strip, so the blur falls on it.
  const ruler = make('ol', 'edgeruler');
  ruler.hidden = true;
  ruler.setAttribute('aria-hidden', 'true');
  for (let row = 0; row < RULER_ROWS; row++) ruler.append(make('li', undefined, `${row * RULER_STEP} px  sharp or soft?  ${row * RULER_STEP}`));
  const rulerButton = make('button', 'play quiet', 'Show the ruler');
  rulerButton.type = 'button';
  rulerButton.dataset['edge'] = 'ruler';
  rulerButton.setAttribute('aria-pressed', 'false');
  rulerButton.addEventListener('click', () => {
    ruler.hidden = !ruler.hidden;
    rulerButton.setAttribute('aria-pressed', String(!ruler.hidden));
    rulerButton.textContent = ruler.hidden ? 'Show the ruler' : 'Hide the ruler';
  });
  const tools = make('div', 'soundrow edgetools');
  tools.append(rulerButton);
  page.append(make('h2', undefined, 'Ruler'), make('p', 'edgenote short', 'Each row says how far it is from the top of the screen. Find the first row that is sharp.'), tools, ruler);

  // Enough rows to scroll, so the top can be watched while lines pass under the clock.
  page.append(make('h2', undefined, 'Lines to scroll'));
  const lines = make('ol', 'edgelines');
  for (let line = 1; line <= 30; line++) lines.append(make('li', undefined, `Line ${line}. Scroll this up under the clock.`));
  page.append(lines);

  function show() {
    const { page: pageHeight, screen } = readings.heights();
    opened.textContent = control.standalone ? 'Home Screen app' : 'Browser tab';
    safe.textContent = `${readings.safeTop()} px`;
    size.textContent = `${pageHeight} of ${screen}`;
    now.textContent = NAMES[control.mode()];
    note.textContent = NOTES[control.mode()];
    for (const pick of picks) pick();
  }
  show();
  return { el: page, dispose: () => {} };
}

/** The window's readings. The safe area is read off an element padded by it, the only way a page can see it. */
export function webEdgeReadings(win: Window): EdgeReadings {
  return {
    safeTop() {
      const probe = win.document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;padding-top:env(safe-area-inset-top)';
      win.document.body.append(probe);
      const px = parseFloat(win.getComputedStyle(probe).paddingTop) || 0;
      probe.remove();
      return Math.round(px);
    },
    heights: () => ({ page: win.innerHeight, screen: win.screen.height }),
  };
}
