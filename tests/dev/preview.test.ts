import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { memoryBackend } from '../../src/dev/memory-backend';
import { createStore } from '../../src/store/store';
import { SECTION_1 } from '../../src/courses/theory';
import { standInServer } from '../../src/dev/account';
import { REAL_KEY, applyTry, previewServer, tryLinks } from '../../src/dev/preview';
import type { Server } from '../../src/account/server';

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
  const heard: ((event: { key: string | null }) => void)[] = [];
  let reloads = 0;
  const win = {
    location: { search: `?try=${word}`, pathname: '/', reload: () => void reloads++ },
    localStorage: store(),
    sessionStorage: store(),
    history: { replaceState: (_state: unknown, _title: string, address: string) => void went.push(address) },
    addEventListener: (_name: 'storage', listener: (event: { key: string | null }) => void) => void heard.push(listener),
  };
  /** News of another tab's write to `key`, as the browser gives it. */
  const told = (key: string | null) => heard.forEach((listener) => listener({ key }));
  return { win: win as unknown as Window, at: () => went.at(-1) ?? '', told, reloads: () => reloads };
}

describe("a deploy preview's links", () => {
  it('each has its words and an address that loads the app again', () => {
    const links = tryLinks();
    expect(links.length).toBeGreaterThan(20);
    const at = links.findIndex(({ label }) => label === 'Delete account');
    expect(links[at + 1]).toEqual({ label: 'Delete account, Apple asks once more', href: './?try=delete-asks' });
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
      ['delete-asks', '/#/settings?page=delete'],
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

    const asks = page('delete-asks');
    await applyTry(asks.win, THEORY);
    expect(standInServer(asks.win).identity.asks).toBe(true);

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
    expect(await nameAt('you-long')).toBe('Alexandria Montgomery-Whitfield');
    expect(await nameAt('you-far')).toBe('Sam');
    expect(await nameAt('you')).toBe('');
    expect(await nameAt('lesson-3-next')).toBe('');
  });

  it('lists the link for the real Sign in with Apple only in a preview that has it, and is on it from that link until any other', async () => {
    expect(tryLinks().some(({ href }) => href === './?try=apple')).toBe(false);
    expect(tryLinks(true).filter(({ href }) => href === './?try=apple')).toEqual([{ label: 'Sign in with Apple, for real', href: './?try=apple' }]);
    expect(tryLinks(true)).toHaveLength(tryLinks().length + 1);

    const real = { identity: { asks: true } } as unknown as Server;
    const it = page('you-in');
    const server = previewServer(it.win, () => Promise.resolve(real));
    // Before any link, and after a link of the stand-in's, the stand-in.
    expect(await server()).not.toBe(real);
    await applyTry(it.win, THEORY);
    expect(it.win.localStorage.getItem(REAL_KEY)).toBeNull();
    expect((await server()).identity.current()).toBe('stand-in-first');
    // Its own link starts from nothing saved, with nobody of the stand-in's signed in, and the real one answers.
    const win = it.win as unknown as { location: { search: string } };
    win.location.search = '?try=apple';
    await applyTry(it.win, THEORY);
    expect(it.at()).toBe('/');
    expect(it.win.localStorage.getItem(REAL_KEY)).toBe('1');
    for (const key of ['ridgesong.account', 'ridgesong.standin.session']) expect(it.win.localStorage.getItem(key), key).toBeNull();
    expect(await server()).toBe(real);
    // Any other link takes the preview off it, so a link's made-up progress never reaches a real account.
    win.location.search = '?try=lesson-3-next';
    await applyTry(it.win, THEORY);
    expect(it.win.localStorage.getItem(REAL_KEY)).toBeNull();
    expect(await server()).not.toBe(real);
    // A page keeps the side it loaded, so when another tab's link moves the preview to the other side, this page loads again.
    expect(it.reloads()).toBe(0);
    it.told('ridgesong.progress');
    expect(it.reloads()).toBe(0);
    it.told(REAL_KEY);
    it.told(null);
    expect(it.reloads()).toBe(2);
    // A preview with no real side stays on the stand-in whatever the link says.
    const plain = page('apple');
    await applyTry(plain.win, THEORY);
    expect((await previewServer(plain.win)()).identity.asks).toBe(false);
    // And it listens for nothing, having only the one side.
    plain.told(REAL_KEY);
    expect(plain.reloads()).toBe(0);
  });

  it('a word no link has opens the app where it would open anyway, and seeds nothing', async () => {
    const it = page('no-such-state');
    expect(await applyTry(it.win, THEORY)).toBeNull();
    expect(it.at()).toBe('/');
    expect(it.win.localStorage.length).toBe(0);
  });
});
