import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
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

  it('open the account\'s pages in each state, on a stand-in that every other link puts back to nothing', async () => {
    const signedIn = page('account-in');
    await applyTry(signedIn.win, THEORY);
    expect(signedIn.at()).toBe('/#/about?page=account');
    expect(signedIn.win.localStorage.getItem('ridgesong.account')).toBe('stand-in-first');
    expect(signedIn.win.localStorage.getItem('ridgesong.standin.session')).toBe('stand-in-first');

    const asking = page('account-ask');
    await applyTry(asking.win, THEORY);
    expect(asking.win.localStorage.getItem('ridgesong.sync')).toBe('somebody-else');

    const failing = page('account-delete-fails');
    await applyTry(failing.win, THEORY);
    expect(failing.at()).toBe('/#/about?page=delete');
    expect(JSON.parse(failing.win.sessionStorage.getItem('ridgesong.standin.faults') ?? '{}')).toEqual({ remove: 'offline' });

    // A link that isn't about the account starts signed out, with nothing on the stand-in's server to sync back in.
    const win = signedIn.win as unknown as { location: { search: string } };
    win.location.search = '?try=lesson-3-next';
    signedIn.win.localStorage.setItem('ridgesong.standin.events.stand-in-first', '[]');
    await applyTry(signedIn.win, THEORY);
    for (const key of ['ridgesong.account', 'ridgesong.standin.session', 'ridgesong.standin.events.stand-in-first', 'ridgesong.sync']) expect(signedIn.win.localStorage.getItem(key), key).toBeNull();
    expect(signedIn.win.localStorage.getItem('ridgesong.progress')).not.toBeNull();
  });

  it('a word no link has opens the app where it would open anyway, and seeds nothing', async () => {
    const it = page('no-such-state');
    expect(await applyTry(it.win, THEORY)).toBeNull();
    expect(it.at()).toBe('/');
    expect(it.win.localStorage.length).toBe(0);
  });
});
