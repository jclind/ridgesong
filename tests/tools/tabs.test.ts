import { expect, it } from 'vitest';
import { createTabHarness } from '../../tools/browser/pages/tabs';
import { until } from '../support/origin';

function pages() {
  const items = new Map<string, string>();
  const tabs: EventTarget[] = [];
  return () => {
    const target = new EventTarget();
    tabs.push(target);
    const localStorage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem(key: string, text: string) {
        items.set(key, text);
        for (const other of tabs) if (other !== target) setTimeout(() => other.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: text })), 0);
      },
      removeItem: (key: string) => void items.delete(key),
      key: (index: number) => [...items.keys()][index] ?? null,
      get length() { return items.size; },
    };
    return createTabHarness({ localStorage, navigator: {}, addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target) } as unknown as Window);
  };
}

it('holds and reads writes and journal entries in the active generation after an erase', async () => {
  const tab = pages()();
  await tab.open({ name: 'a', locks: false });
  await tab.erase();
  tab.holdWrites(true);
  const ids = await tab.record(1);
  await until(() => tab.held() === 1);
  expect(tab.journal()).toEqual(ids);
  expect(await tab.stored()).toEqual([]);
  tab.holdWrites(false);
  expect(await tab.release()).toEqual(ids);
  await tab.settled();
  expect(tab.writes()).toBe(1);
  expect(tab.journal()).toEqual([]);
});

it.each([false, true])('a held write stays retired when erasing, including an existing generation: %s', async (alreadyErased) => {
  const page = pages();
  const a = page();
  await a.open({ name: 'a', locks: false });
  if (alreadyErased) await a.erase();
  const b = page();
  await b.open({ name: 'b', locks: false });
  b.holdWrites(true);
  await b.record(1);
  await until(() => b.held() === 1);
  await a.erase();
  b.holdWrites(false);
  await b.release();
  await until(() => b.reloaded());
  await b.settled();
  // Let the eraser process the delayed storage event before another open cleans up.
  await new Promise((resolve) => setTimeout(resolve, 30));
  await a.settled();
  expect(a.known()).toEqual([]);
  expect(await a.stored()).toEqual([]);
  const fresh = page();
  await fresh.open({ name: 'fresh', locks: false });
  expect(fresh.known()).toEqual([]);
  expect(await fresh.stored()).toEqual([]);
  expect(fresh.journal()).toEqual([]);
});

it('keeps tab two writable during the held final save and rechecks its new answer', async () => {
  const page = pages();
  const a = page();
  const b = page();
  await a.open({ name: 'a', locks: false });
  await b.open({ name: 'b', locks: false });
  a.signOut();
  await until(() => a.saving());
  const ids = await b.record(1);
  await b.settled();
  a.releaseSave();
  await until(() => a.signOutResult() !== null);
  expect(a.signOutResult()).toBe(true);
  expect(a.saved()).toEqual(ids);
  expect(await a.stored()).toEqual([]);
});
