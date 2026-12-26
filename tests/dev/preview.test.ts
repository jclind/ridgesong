import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import type { Route } from '../../src/core/controller';
import { STORAGE_KEY } from '../../src/core/storage';
import { memoryBackend } from '../../src/dev/memory-backend';
import { createStore } from '../../src/store/store';
import { createRouter, routeOf } from '../../src/shell/router';
import { appRoute, HOME } from '../../src/shell/routes';
import { applyTry, tryLinks } from '../../src/dev/preview';

/** A page as a preview link opens it: an address with the link's word, and nothing saved. */
function page(word: string) {
  const store = () => {
    const items = new Map<string, string>();
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
      key: (index: number) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    };
  };
  const went: string[] = [];
  const win = { location: { search: `?try=${word}`, pathname: '/' }, localStorage: store(), sessionStorage: store(), history: { replaceState: (_state: unknown, _title: string, address: string) => void went.push(address) } };
  return { win: win as unknown as Window, at: () => went.at(-1) ?? '' };
}

describe("a deploy preview's links", () => {
  it('each has its words and an address that loads the app again', () => {
    const links = tryLinks();
    expect(links.length).toBeGreaterThan(20);
    for (const { label, href } of links) expect(href, label).toMatch(/^\.\/\?try=[a-z0-9-]+$/);
    expect(new Set(links.map(({ href }) => href)).size).toBe(links.length);
  });

  it("open a section's card, its practice lesson, or its test, for the section whose checkpoint was passed, whatever was played since", async () => {
    // A review lesson on each day after the checkpoint is the last thing saved, and names no section.
    for (const [word, address] of [
      ['test-waiting', `/#/songbook?section=${SECTION_1.id}`],
      ['test-ready', `/#/songbook?section=${SECTION_1.id}`],
      ['mastered', `/#/songbook?section=${SECTION_1.id}`],
      ['test-failed', `/#/practice?section=${SECTION_1.id}`],
    ] as const) {
      const it = page(word);
      await applyTry(it.win, THEORY);
      expect(it.at(), word).toBe(address);
    }
    const open = page('test-last');
    await applyTry(open.win, THEORY);
    expect(open.at()).toMatch(new RegExp(`^/#/test\\?run=[^&]+&section=${SECTION_1.id}$`));
  });

  it('a word no link has opens the app where it would open anyway, and seeds nothing', async () => {
    const it = page('no-such-state');
    expect(await applyTry(it.win, THEORY)).toBeNull();
    expect(it.at()).toBe('/');
    expect(it.win.localStorage.length).toBe(0);
  });
});


it('keeps the sitting named by every preview link after saved progress loads', async () => {
  for (const { href } of tryLinks()) {
    const word = href.split('=')[1] ?? '';
    const it = page(word);
    await applyTry(it.win, THEORY);
    const text = it.win.localStorage.getItem(STORAGE_KEY);
    const store = await createStore({ backend: memoryBackend(text ? { [STORAGE_KEY]: text } : {}), now: () => Date.parse('2026-12-08T20:00:00Z'), timeZone: 'America/New_York', locks: null });
    let hash = it.at().split('#')[1] ?? '';
    const wanted = appRoute(routeOf(hash));
    const router = createRouter({
      page: {
        hash: () => hash,
        push: (value) => { hash = value.slice(1); },
        replace: (value) => { hash = value.slice(1); },
        depth: () => null,
        back: () => {},
        listen: () => () => {},
      },
      known: (route) => appRoute(route, store.events(THEORY.id).map((event) => event.run.id)),
      home: HOME,
      show: () => {},
    });
    // Parse without narrowing first, so the expected run has not already been dropped.
    const named = routeOf(it.at().split('#')[1] ?? '');
    for (const key of ['run', 'streak']) {
      const id = named.params?.[key];
      if (id !== undefined) {
        expect(store.events(THEORY.id).some((event) => event.run.id === id), word).toBe(true);
        expect((router.current() as Route).params?.[key], word).toBe(id);
      }
    }
    expect(router.current().name).toBe(wanted.name);
    router.stop();
  }
});
