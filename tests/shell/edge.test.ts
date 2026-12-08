import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOP_BAND, TOP_BANDS, TOP_EDGES, startTopEdge, topEdgeFor } from '../../src/shell/edge';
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
    expect([...sheet.matchAll(/var\(--top-band, (\d+)px\)/g)].map((match) => Number(match[1]))).toEqual([TOP_BAND, TOP_BAND, TOP_BAND, TOP_BAND]);
  });

  it('is a route with an optional state, like the parts page', () => {
    expect(appRoute({ name: 'edge' })).toEqual({ name: 'edge' });
    expect(appRoute({ name: 'edge', params: { top: 'frame', band: '12' } })).toEqual({ name: 'edge', params: { top: 'frame', band: '12' } });
  });
});
