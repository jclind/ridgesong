import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { memoryBackend } from '../../src/dev/memory-backend';
import { createStore } from '../../src/store/store';
import { SECTION_1 } from '../../src/courses/theory';
import type { Route } from '../../src/core/controller';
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

  it('open You, Settings, and the offer of an account in each state, on a stand-in that every other link puts back to nothing', async () => {
    for (const [word, address] of [
      ['you', '/#/you'],
      ['you-new', '/#/you'],
      ['settings', '/#/settings'],
      ['signout', '/#/settings?page=signout'],
      ['backup-new', '/#/settings?page=backup'],
      ['played', '/#/settings?page=played'],
    ] as const) {
      const it = page(word);
      await applyTry(it.win, THEORY);
      expect(it.at(), word).toBe(address);
    }
    // The offer opens as the page about the mastery test leaves it, for the checkpoint that won the card.
    const offer = page('offer');
    expect(await applyTry(offer.win, THEORY)).toMatchObject({ firstToday: true });
    expect(offer.at()).toMatch(/^\/#\/lesson-end\?day=first&page=offer&run=[^&]+$/);

    const lasting = page('you-problem');
    await applyTry(lasting.win, THEORY);
    expect(JSON.parse(lasting.win.localStorage.getItem('ridgesong.account.trouble') ?? 'null')).toMatchObject({ account: 'stand-in-first', kind: 'refused', days: ['2000-01-01', '2000-01-02', '2000-01-03'] });

    const signedIn = page('you-in');
    await applyTry(signedIn.win, THEORY);
    expect(signedIn.at()).toBe('/#/you');
    expect(signedIn.win.localStorage.getItem('ridgesong.account')).toBe('stand-in-first');
    expect(signedIn.win.localStorage.getItem('ridgesong.standin.session')).toBe('stand-in-first');

    const asking = page('you-ask');
    await applyTry(asking.win, THEORY);
    expect(asking.win.localStorage.getItem('ridgesong.sync')).toBe('somebody-else');

    const failing = page('delete-fails');
    await applyTry(failing.win, THEORY);
    expect(failing.at()).toBe('/#/settings?page=delete');
    expect(JSON.parse(failing.win.sessionStorage.getItem('ridgesong.standin.faults') ?? '{}')).toEqual({ remove: 'offline' });

    // A link that isn't about the account starts signed out, with nothing on the stand-in's server to sync back in.
    const win = signedIn.win as unknown as { location: { search: string } };
    win.location.search = '?try=lesson-3-next';
    signedIn.win.localStorage.setItem('ridgesong.standin.events.stand-in-first', '[]');
    await applyTry(signedIn.win, THEORY);
    for (const key of ['ridgesong.account', 'ridgesong.account.trouble', 'ridgesong.standin.session', 'ridgesong.standin.events.stand-in-first', 'ridgesong.sync']) expect(signedIn.win.localStorage.getItem(key), key).toBeNull();
    expect(signedIn.win.localStorage.getItem('ridgesong.progress')).not.toBeNull();
  });

  it('give the learner a name where the link says one, saved as the store saves it, and none anywhere else', async () => {
    const nameAt = async (word: string) => {
      const it = page(word);
      await applyTry(it.win, THEORY);
      const store = await createStore({ backend: memoryBackend({ [STORAGE_KEY]: it.win.localStorage.getItem(STORAGE_KEY) ?? '' }), now: () => Date.now(), locks: null });
      return store.name();
    };
    expect(await nameAt('you-in')).toBe('Sam');
    expect(await nameAt('you-long')).toBe('Bartholomew Fitzwilliams');
    expect(await nameAt('you-far')).toBe('Sam');
    expect(await nameAt('you')).toBe('');
    expect(await nameAt('lesson-3-next')).toBe('');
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
  // Every link seeds its own progress and opens a store on it, a year of it for one of them. With the account's links that is
  // some forty stores, which takes about eight seconds here and ran past twenty on a slower machine.
}, 90_000);
