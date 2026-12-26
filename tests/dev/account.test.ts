import { describe, expect, it } from 'vitest';
import { APPLE_KEY, EVENTS_PREFIX, FAULTS_KEY, LEAVING_KEY, SESSION_KEY, STAND_IN_STATES, devServer, resetStandIn, standInServer, standInUid } from '../../src/dev/account';
import type { CarriedEvent } from '../../src/core/storage';
import { ACCOUNT_KEY, HALT_KEY } from '../../src/account/web';
import { SYNC_DEVICE_KEY, SYNC_PREFIX } from '../../src/sync/memory';

function storage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}
const page = () => ({ localStorage: storage(), sessionStorage: storage() });
const made = (id: string): CarriedEvent => ({ course: 'theory', event: { id, type: 'hint', day: '2026-12-23', at: 1 } });

describe('the stand-in for the server', () => {
  it('signs a learner in and out, and tells who watches', async () => {
    const server = standInServer(page());
    const seen: (string | null)[] = [];
    server.identity.watch((account) => seen.push(account));
    expect(server.identity.current()).toBeNull();
    expect(await server.identity.signIn()).toBe('stand-in-first');
    expect(server.identity.current()).toBe('stand-in-first');
    expect(await server.identity.confirm()).toBe('stands');
    await server.identity.signOut();
    expect(seen).toEqual(['stand-in-first', null]);
  });

  it("keeps each account's events on the page, and lets only the account signed in at them", async () => {
    const tab = page();
    const server = standInServer(tab);
    await expect(server.remote('stand-in-first').push([made('a')])).rejects.toMatchObject({ failure: 'refused' });
    const uid = await server.identity.signIn();
    const remote = server.remote(uid);
    await remote.push([made('a'), made('b')]);
    await remote.push([made('b'), made('c')]);
    const first = await remote.pull(null, 2);
    expect(first.map(({ event }) => event?.event.id)).toEqual(['a', 'b']);
    expect((await remote.pull(first[1]?.cursor ?? null, 2)).map(({ event }) => event?.event.id)).toEqual(['c']);
    expect(await remote.latest()).toBeTypeOf('number');
    await expect(server.remote('stand-in-other').pull(null, 2)).rejects.toMatchObject({ failure: 'refused' });
    // Nothing is sent anywhere: it is all in this page's own storage.
    expect(tab.localStorage.items.has(EVENTS_PREFIX + uid)).toBe(true);
    await server.erase(uid);
    expect(await remote.pull(null, 10)).toEqual([]);
  });

  it('makes the same learner somebody new once their account is deleted', async () => {
    const tab = page();
    const server = standInServer(tab);
    const uid = await server.identity.signIn();
    // Only the account signed in can be deleted.
    await expect(server.identity.remove('stand-in-somebody')).rejects.toMatchObject({ why: 'failed' });
    await server.identity.remove(uid);
    expect(server.identity.current()).toBeNull();
    expect(standInUid(tab, 'first')).toBe('stand-in-first-2');
    expect(await server.identity.signIn()).not.toBe(uid);
  });

  it('fails the way a try link asked: signing in, sync, or the delete', async () => {
    const tab = page();
    tab.sessionStorage.setItem(FAULTS_KEY, JSON.stringify({ signIn: 'offline' }));
    await expect(standInServer(tab).identity.signIn()).rejects.toMatchObject({ why: 'offline' });
    tab.sessionStorage.setItem(FAULTS_KEY, JSON.stringify({ sync: 'refused', remove: 'offline' }));
    const server = standInServer(tab);
    const uid = await server.identity.signIn();
    await expect(server.remote(uid).pull(null, 1)).rejects.toMatchObject({ failure: 'refused' });
    await expect(server.identity.remove(uid)).rejects.toMatchObject({ why: 'offline' });
    expect(server.identity.current()).toBe(uid);
  });
});

describe('putting the stand-in in a state', () => {
  it('clears who is signed in, the hint, what sync kept, and the stand-in\'s server, and leaves saved progress alone', () => {
    const tab = page();
    for (const key of [SESSION_KEY, ACCOUNT_KEY, SYNC_DEVICE_KEY, `${SYNC_PREFIX}stand-in-first`, `${EVENTS_PREFIX}stand-in-first`, 'ridgesong.progress', 'ridgesong.progress.journal.abc']) tab.localStorage.setItem(key, 'x');
    tab.sessionStorage.setItem(APPLE_KEY, 'second');
    resetStandIn(tab);
    expect([...tab.localStorage.items.keys()].sort()).toEqual(['ridgesong.progress', 'ridgesong.progress.journal.abc']);
    expect(tab.sessionStorage.items.size).toBe(0);
  });

  it('sets up each named state: signed in, a device another account joined, and what goes wrong', async () => {
    const tab = page();
    resetStandIn(tab, STAND_IN_STATES['ask']);
    expect(tab.localStorage.getItem(SESSION_KEY)).toBe('stand-in-first');
    expect(tab.localStorage.getItem(ACCOUNT_KEY)).toBe('stand-in-first');
    expect(tab.localStorage.getItem(SYNC_DEVICE_KEY)).toBe('somebody-else');
    resetStandIn(tab, STAND_IN_STATES['offline']);
    expect(tab.localStorage.getItem(SYNC_DEVICE_KEY)).toBeNull();
    expect(JSON.parse(tab.sessionStorage.getItem(FAULTS_KEY) ?? '{}')).toEqual({ sync: 'offline' });
    expect(Object.keys(STAND_IN_STATES).sort()).toEqual(['ask', 'asks', 'delete-fails', 'in', 'lasting', 'leaving', 'offline', 'out', 'signin-fails', 'trouble', 'undeleted']);
    // What a delete wrote down before it stopped, for the two states that come after one.
    resetStandIn(tab, STAND_IN_STATES['leaving']);
    expect(JSON.parse(tab.localStorage.getItem(LEAVING_KEY) ?? 'null')).toEqual(['stand-in-first']);
    // The stand-in's server says the account is marked, takes nothing more for it, and never takes the mark back.
    const marked = standInServer(tab);
    expect(await marked.marked('stand-in-first')).toBe(true);
    await expect(marked.remote('stand-in-first').push([{ course: 'theory', event: { id: 'late', type: 'hint', day: '2026-12-23', at: 1 } as never }])).rejects.toMatchObject({ failure: 'refused' });
    await marked.mark('stand-in-first');
    expect(JSON.parse(tab.localStorage.getItem(LEAVING_KEY) ?? 'null')).toEqual(['stand-in-first']);
    resetStandIn(tab, STAND_IN_STATES['undeleted']);
    expect(tab.localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(JSON.parse(tab.localStorage.getItem(HALT_KEY) ?? 'null')).toEqual({ account: 'stand-in-first', left: true });
    resetStandIn(tab);
    expect(tab.localStorage.getItem(HALT_KEY)).toBeNull();
  });
});

describe("a dev build's server", () => {
  const win = (search: string) => {
    const went: string[] = [];
    const tab = { ...page(), location: { search, pathname: '/', hash: '#/you' }, history: { state: null, replaceState: (_state: unknown, _title: string, address: string) => void went.push(address) } };
    return { win: tab as unknown as Window, tab, at: () => went.at(-1) };
  };
  const emulators = () => {
    const asked: string[] = [];
    return { asked, load: () => Promise.resolve({ emulatorServer: (who: () => string) => Promise.resolve(void asked.push(who()) as never), emulatorWindowServer: () => Promise.resolve(void asked.push('window') as never) }) };
  };

  it('is none until the address asks for accounts, so a check of the app sees it as a production build has it', () => {
    const plain = win('?seed=fresh');
    expect(devServer(plain.win, emulators().load)).toBeNull();
    expect(plain.at()).toBeUndefined();
    // Asked once, it is on for the tab, and off again when the address says so.
    const asked = win('?account=out');
    expect(devServer(asked.win, emulators().load)).not.toBeNull();
    const later = { ...asked.win, location: { search: '', pathname: '/', hash: '' } } as unknown as Window;
    expect(devServer(later, emulators().load)).not.toBeNull();
    expect(devServer({ ...asked.win, location: { search: '?account=off', pathname: '/', hash: '' } } as unknown as Window, emulators().load)).toBeNull();
    expect(devServer(later, emulators().load)).toBeNull();
  });

  it('is the stand-in unless the address asks for the emulators, and takes its own words out of the address', async () => {
    const plain = win('?seed=fresh&account=out');
    const none = emulators();
    const server = await devServer(plain.win, none.load)?.();
    expect(await server?.identity.signIn()).toBe('stand-in-first');
    expect(none.asked).toEqual([]);
    expect(plain.at()).toBe('/?seed=fresh#/you');

    const emulated = win('?server=emulator&apple=alice&seed=fresh');
    const some = emulators();
    await devServer(emulated.win, some.load)?.();
    expect(some.asked).toEqual(['alice']);
    expect(emulated.at()).toBe('/?seed=fresh#/you');
    // The site's own sign-in window, on the emulators.
    const windowed = win('?server=window&seed=fresh');
    const one = emulators();
    await devServer(windowed.win, one.load)?.();
    expect(one.asked).toEqual(['window']);
    // Kept for the tab, so a reload is still on the emulators as the same learner.
    await devServer({ ...emulated.win, location: { search: '', pathname: '/', hash: '' } } as unknown as Window, some.load)?.();
    expect(some.asked).toEqual(['alice', 'alice']);
  });

  it('keeps the asks state across a reload and clears it with another state', async () => {
    const asked = win('?account=asks');
    const load = emulators().load;
    const first = await devServer(asked.win, load)?.();
    expect(first?.identity.asks).toBe(true);
    expect(first?.identity.current()).toBe('stand-in-first');
    const later = { ...asked.win, location: { search: '', pathname: '/', hash: '' } } as unknown as Window;
    const reloaded = await devServer(later, load)?.();
    expect(reloaded?.identity.asks).toBe(true);
    expect(reloaded?.identity.current()).toBe('stand-in-first');
    await expect(reloaded?.identity.again('stand-in-first')).resolves.toBeUndefined();
    resetStandIn(asked.tab, STAND_IN_STATES['in']);
    expect(standInServer(asked.tab).identity.asks).toBe(false);
  });

  it('puts the stand-in in a named state, and stops for a name it does not have', () => {
    const asked = win('?account=in');
    devServer(asked.win, emulators().load);
    expect(asked.tab.localStorage.getItem(ACCOUNT_KEY)).toBe('stand-in-first');
    expect(asked.at()).toBe('/#/you');
    expect(() => devServer(win('?account=nope').win, emulators().load)).toThrow(/no account state named "nope"/);
  });
});
