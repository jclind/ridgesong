import { describe, expect, it } from 'vitest';
import type { Server } from '../../src/account/server';
import { THEORY } from '../../src/courses';
import { REAL_KEY, applyTry, previewServer } from '../../src/dev/preview';
import { SYNC_DEVICE_KEY, webSyncDevice } from '../../src/sync/memory';

/** Two preview tabs sharing one localStorage with capturing/bubbling storage events. */
function previewOrigin() {
  const items = new Map<string, string>();
  type Heard = { key?: string | null; oldValue?: string | null; newValue?: string | null; persisted?: boolean; stopImmediatePropagation(): void };
  const tabs = new Map<symbol, { name: string; first: boolean; listener: (event: Heard) => void }[]>();
  const dispatch = (from: symbol, name: string, fields: { key?: string | null; oldValue?: string | null; newValue?: string | null }) => {
    for (const [id, heard] of tabs) {
      if (id === from) continue;
      let stopped = false;
      const event: Heard = { ...fields, stopImmediatePropagation: () => void (stopped = true) };
      for (const { listener } of [...heard.filter((item) => item.name === name && item.first), ...heard.filter((item) => item.name === name && !item.first)]) {
        if (stopped) break;
        listener(event);
      }
    }
  };
  const openTab = (word: string) => {
    const id = Symbol(word);
    const heard: { name: string; first: boolean; listener: (event: Heard) => void }[] = [];
    tabs.set(id, heard);
    const session = new Map<string, string>();
    let reloads = 0;
    const localStorage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem(key: string, value: string) {
        const oldValue = items.get(key) ?? null;
        items.set(key, value);
        if (oldValue !== value) dispatch(id, 'storage', { key, oldValue, newValue: value });
      },
      removeItem(key: string) {
        const oldValue = items.get(key) ?? null;
        if (!items.delete(key)) return;
        dispatch(id, 'storage', { key, oldValue, newValue: null });
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    };
    const sessionStorage = {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => void session.set(key, value),
      removeItem: (key: string) => void session.delete(key),
    };
    const win = {
      location: { search: word ? `?try=${word}` : '', pathname: '/', reload: () => void reloads++ },
      localStorage,
      sessionStorage,
      history: { replaceState: () => {} },
      addEventListener: (name: string, listener: (event: Heard) => void, first: boolean | { capture?: boolean } = false) => void heard.push({ name, listener, first: first === true || (typeof first === 'object' && first.capture === true) }),
    } as unknown as Window;
    const shown = (persisted: boolean) => {
      let stopped = false;
      const event: Heard = { persisted, stopImmediatePropagation: () => void (stopped = true) };
      for (const { listener } of [...heard.filter((item) => item.name === 'pageshow' && item.first), ...heard.filter((item) => item.name === 'pageshow' && !item.first)]) {
        if (stopped) break;
        listener(event);
      }
    };
    return { win, shown, reloads: () => reloads };
  };
  return { items, openTab };
}

describe("a preview's two sides, across two tabs", () => {
  it('applyTry() changes REAL_KEY before resetStandIn() so a stand-in tab cannot write its fake device account back onto the real Apple preview', async () => {
    const site = previewOrigin();
    const real = { identity: { asks: true } } as unknown as Server;

    // Tab 1 opens on a stand-in link that joined the device to a stand-in account.
    const tab1 = site.openTab('you-ask');
    previewServer(tab1.win, () => Promise.resolve(real));
    await applyTry(tab1.win, THEORY);
    webSyncDevice(() => tab1.win.localStorage, tab1.win);
    expect(site.items.get(SYNC_DEVICE_KEY)).toBe('somebody-else');

    // Tab 2 opens the real Sign in with Apple link (?try=apple).
    const tab2 = site.openTab('apple');
    previewServer(tab2.win, () => Promise.resolve(real));
    await applyTry(tab2.win, THEORY);

    expect(site.items.get(REAL_KEY)).toBe('1');
    expect(tab1.reloads()).toBe(1);
    // Tab 1 must NOT have heard resetStandIn() remove ridgesong.sync and written 'somebody-else' back!
    expect(site.items.get(SYNC_DEVICE_KEY) ?? null).toBeNull();
  });

  it('a stand-in preview tab that is already leaving never loads the real server before its reload completes', async () => {
    const site = previewOrigin();
    let realLoads = 0;
    const real = { identity: { asks: true } } as unknown as Server;

    // Tab 1 loads on a stand-in link with made-up progress and signed out (server() not called yet).
    const tab1 = site.openTab('lesson-3-next');
    const server1 = previewServer(tab1.win, () => {
      realLoads += 1;
      return Promise.resolve(real);
    });
    await applyTry(tab1.win, THEORY);

    // Tab 2 opens ?try=apple, setting REAL_KEY = '1'. Tab 1 triggers reload (leaving = true).
    const tab2 = site.openTab('apple');
    previewServer(tab2.win, () => Promise.resolve(real));
    await applyTry(tab2.win, THEORY);
    expect(tab1.reloads()).toBe(1);

    // Before Tab 1's reload unloads the page, something on Tab 1 asks for its server (e.g. prepare() or signIn()).
    // Tab 1 holds made-up progress and is leaving, so it must NOT load the real Firebase server.
    const got = await server1().catch(() => null);
    expect(got).not.toBe(real);
    expect(realLoads).toBe(0);
  });
});
