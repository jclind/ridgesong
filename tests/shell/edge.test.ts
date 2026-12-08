import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOP_BAND, TOP_BANDS, TOP_EDGES, startTopEdge, topEdgeFor } from '../../src/shell/edge';
import { appRoute } from '../../src/shell/routes';

const root = () => {
  const set: { [name: string]: string } = {};
  return { dataset: {} as { [name: string]: string | undefined }, style: { setProperty: (name: string, value: string) => void (set[name] = value) }, set };
};

describe('the top of the screen', () => {
  it('keeps clear of the blur when opened from the Home Screen, and leaves a browser tab alone', () => {
    expect(topEdgeFor(true)).toBe('cover');
    expect(topEdgeFor(false)).toBe('off');
  });

  it('stamps the root element with the way and the band at the start, which is what the stylesheet reads', () => {
    const home = root();
    const control = startTopEdge(home, true);
    expect(home.dataset['top']).toBe('cover');
    expect(home.set['--top-band']).toBe(`${TOP_BAND}px`);
    expect(control.standalone).toBe(true);
    const tab = root();
    startTopEdge(tab, false);
    expect(tab.dataset['top']).toBe('off');
  });

  it('changes the way, the band, or both, and keeps the one not named', () => {
    const el = root();
    const control = startTopEdge(el, false);
    control.set('clear');
    expect([el.dataset['top'], el.set['--top-band'], control.mode(), control.band()]).toEqual(['clear', `${TOP_BAND}px`, 'clear', TOP_BAND]);
    control.set('cover', 40);
    expect([el.dataset['top'], el.set['--top-band'], control.band()]).toEqual(['cover', '40px', 40]);
    control.set('off');
    expect([el.dataset['top'], el.set['--top-band']]).toEqual(['off', '40px']);
  });

  it('offers the default band among the bands to try', () => {
    expect(TOP_BANDS).toContain(TOP_BAND);
    expect(TOP_EDGES).toEqual(['cover', 'clear', 'off']);
  });

  it('has a rule in the stylesheet for every way that moves the screen, and none for off', () => {
    const sheet = readFileSync('src/app.css', 'utf8');
    expect(sheet).toContain("html:is([data-top='cover'], [data-top='clear']) #app {\n  padding-top: calc(env(safe-area-inset-top) + var(--top-band, 24px));");
    expect(sheet).toContain("html[data-top='cover'] #app::before {");
    expect(sheet).not.toContain("[data-top='off']");
    // The stylesheet's fallback band is the default band.
    expect([...sheet.matchAll(/var\(--top-band, (\d+)px\)/g)].map((match) => Number(match[1]))).toEqual([TOP_BAND, TOP_BAND, TOP_BAND]);
  });

  it('is a route with an optional state, like the parts page', () => {
    expect(appRoute({ name: 'edge' })).toEqual({ name: 'edge' });
    expect(appRoute({ name: 'edge', params: { top: 'clear', band: '32' } })).toEqual({ name: 'edge', params: { top: 'clear', band: '32' } });
  });
});
