import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOP_BAND, TOP_BANDS, TOP_EDGES, sheetEdgeFor, startTopEdge, topEdgeFor } from '../../src/shell/edge';
import { appRoute } from '../../src/shell/routes';

const root = () => {
  const set: { [name: string]: string } = {};
  return { dataset: {} as { [name: string]: string | undefined }, style: { setProperty: (name: string, value: string) => void (set[name] = value) }, set };
};

describe('the top of the screen', () => {
  it('puts up a bar when opened from the Home Screen, and leaves a browser tab alone', () => {
    expect(topEdgeFor(true)).toBe('bar');
    expect(topEdgeFor(false)).toBe('off');
  });

  it('stamps the root element with the way and the band at the start, which is what the stylesheet reads', () => {
    const home = root();
    const control = startTopEdge(home, true);
    expect(home.dataset['top']).toBe('bar');
    expect(home.set['--top-band']).toBe(`${TOP_BAND}px`);
    expect(control.standalone).toBe(true);
    const tab = root();
    startTopEdge(tab, false);
    expect(tab.dataset['top']).toBe('off');
  });

  it('changes the way, the band, or both, and keeps the one not named', () => {
    const el = root();
    const control = startTopEdge(el, false);
    control.set('frame');
    expect([el.dataset['top'], el.set['--top-band'], control.mode(), control.band()]).toEqual(['frame', `${TOP_BAND}px`, 'frame', TOP_BAND]);
    control.set('cover', 40);
    expect([el.dataset['top'], el.set['--top-band'], control.band()]).toEqual(['cover', '40px', 40]);
    control.set('bar');
    expect([el.dataset['top'], el.set['--top-band']]).toEqual(['bar', '40px']);
    control.set('off', 0);
    expect([el.dataset['top'], el.set['--top-band']]).toEqual(['off', '0px']);
  });

  it('offers the default band and no band at all among the bands to try', () => {
    expect(TOP_BANDS).toContain(TOP_BAND);
    expect(TOP_BANDS).toContain(0);
    expect(TOP_EDGES).toEqual(['bar', 'frame', 'cover', 'off']);
  });

  it('makes the bar a real element fixed across the top, because WebKit does not find a ::before box', () => {
    const page = readFileSync('index.html', 'utf8');
    // A child of the body, outside #app, so no screen can take it away.
    expect(page).toMatch(/<body>\s*(<!--[^]*?-->\s*)?<div id="topbar" aria-hidden="true"><\/div>\s*<main id="app"><\/main>/);
    const sheet = readFileSync('src/app.css', 'utf8');
    const bar = /html\[data-top='bar'\] #topbar \{([^}]*)\}/.exec(sheet)?.[1] ?? '';
    for (const line of ['position: fixed;', 'top: 0;', 'left: 0;', 'right: 0;', 'background: var(--board);']) expect(bar).toContain(line);
    // WebKit looks 4 px down and ignores the color of a bar 10 px tall or less, so even a band of 0 gets 12 px.
    expect(bar).toContain('height: calc(env(safe-area-inset-top) + max(var(--top-band, 24px), 12px));');
    // Only the first try, kept to compare, is a painted box.
    expect([...sheet.matchAll(/\[data-top='(\w+)'\][^{]*::before/g)].map((match) => match[1])).toEqual(['bar', 'cover']);
    expect(sheet).toContain("html[data-top='bar'] #topbar::before {");
  });

  it('has a rule in the stylesheet for every way that moves the screen, and none for off', () => {
    const sheet = readFileSync('src/app.css', 'utf8');
    expect(sheet).toContain("html:is([data-top='bar'], [data-top='frame'], [data-top='cover']) #app {\n  padding-top: calc(env(safe-area-inset-top) + var(--top-band, 24px));");
    expect(sheet).toContain("html[data-top='frame'],\nhtml[data-top='frame'] body {\n  height: 100%;\n  overflow: hidden;");
    expect(sheet).toContain("html[data-top='frame'] #app .screen {\n  overflow-y: auto;");
    expect(sheet).not.toContain("[data-top='off']");
    // The stylesheet's fallback band is the default band.
    const bands = [...sheet.matchAll(/var\(--top-band, (\d+)px\)/g)].map((match) => Number(match[1]));
    expect(bands.length).toBeGreaterThan(3);
    expect(new Set(bands)).toEqual(new Set([TOP_BAND]));
  });

  it('is a route with an optional state, like the parts page', () => {
    expect(appRoute({ name: 'edge' })).toEqual({ name: 'edge' });
    expect(appRoute({ name: 'edge', params: { top: 'frame', band: '12' } })).toEqual({ name: 'edge', params: { top: 'frame', band: '12' } });
  });
});

/** The rule in a stylesheet whose selector is exactly `selector`, without its braces. */
const rule = (sheet: string, selector: string) => {
  const at = sheet.indexOf(`${selector} {`);
  return at < 0 ? '' : sheet.slice(at, sheet.indexOf('}', at));
};

describe('the bottom of the screen, under the answer sheet', () => {
  it('shows the card unless the address asks for the full-bleed sheet', () => {
    expect(sheetEdgeFor('')).toBe('card');
    expect(sheetEdgeFor('?sheet=edge')).toBe('edge');
    expect(sheetEdgeFor('?seed=fresh&sheet=edge')).toBe('edge');
    expect(sheetEdgeFor('?sheet=card')).toBe('card');
    expect(sheetEdgeFor('?sheet=Edge')).toBe('card');
    expect(sheetEdgeFor('?sheet=')).toBe('card');
  });

  it('floats the card inside the screen, never fixed, with Continue exactly where Check was', () => {
    const app = readFileSync('src/app.css', 'utf8');
    const screens = readFileSync('src/screens.css', 'utf8');
    const card = rule(app, "html:not([data-sheet='edge']) #app .sheet12");
    expect(card).not.toContain('position');
    // The designs' sheet is absolute in the screen, so the card is too.
    expect(rule(screens, '.sheet12')).toContain('position: absolute;');
    // The designs' sheet pads its Continue button as far in as the Check button under it.
    // The card's inset and its own padding add up to the same, so the button doesn't move.
    const px = (text: string, name: string) => Number(new RegExp(`(?:^|[\\s;{])${name}: (\\d+)px;`).exec(text)?.[1]);
    const pad = (text: string) => /padding: (\d+)px (\d+)px (\d+)px;/.exec(text)?.slice(2).map(Number) ?? [Number.NaN, Number.NaN];
    const [side = Number.NaN, foot = Number.NaN] = pad(rule(screens, '.sheet12'));
    const [cardSide = Number.NaN, cardFoot = Number.NaN] = pad(card);
    expect([side, foot]).toEqual([20, 22]);
    expect(px(card, 'left') + cardSide).toBe(side);
    expect(px(card, 'right') + cardSide).toBe(side);
    expect(px(card, 'bottom') + cardFoot).toBe(foot);
    // Its corners are the pill's radius plus the padding beside the button.
    const pill = px(rule(screens, '.pill'), 'border-radius');
    expect(rule(app, "html:not([data-sheet='edge']) #app .sheet12 > .bg12")).toContain(`border-radius: ${pill + cardSide}px;`);
    // Only the full-bleed sheet is fixed.
    expect([...app.matchAll(/^([^\n{]*\.sheet12[^\n{]*) \{[^}]*position: fixed;/gm)].map((match) => match[1])).toEqual(["html[data-sheet='edge'] #app .sheet12", "html[data-sheet='edge'] #app .sheet12 > .edge12"]);
  });

  it('gives the full-bleed sheet a fixed strip WebKit can read from the first frame', () => {
    const app = readFileSync('src/app.css', 'utf8');
    const screens = readFileSync('src/screens.css', 'utf8');
    expect(rule(app, '#app .sheet12 > .edge12')).toContain('display: none;');
    const strip = rule(app, "html[data-sheet='edge'] #app .sheet12 > .edge12");
    for (const line of ['display: block;', 'position: fixed;', 'bottom: 0;', 'pointer-events: none;']) expect(strip).toContain(line);
    // WebKit reads no color from a box 10 px tall or less.
    expect(Number(/height: (\d+)px;/.exec(strip)?.[1])).toBeGreaterThan(10);
    for (const kind of ['right', 'wrong', 'almost']) expect(rule(app, `html[data-sheet='edge'] #app .sheet12.${kind} > .edge12`)).toMatch(/background: /);
    // The words fade in from nothing, and WebKit skips a box it can barely see, so the strip is left out.
    expect(screens).toContain('.sheet12 > :not(.pill, .bg12, .edge12) { animation: words12');
    // The screen draws the strip and swaps it for a new one when the color changes.
    const screen = readFileSync('src/lesson/screen.ts', 'utf8');
    expect(screen).toContain('<div class="bg12"></div><div class="edge12"></div>');
    expect(screen).toMatch(/classList\.replace\('wrong', 'almost'\);[^]*?strip\?\.replaceWith\(strip\.cloneNode\(\)\)/);
  });

  it('hides the box Netlify puts across the bottom of a deploy preview', () => {
    expect(rule(readFileSync('src/app.css', 'utf8'), '[data-netlify-deploy-id]')).toContain('display: none !important;');
  });
});
