import { describe, expect, it } from 'vitest';
import { webBackend } from '../../src/store/web-backend';

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, text: string) => void items.set(key, text),
    removeItem: (key: string) => void items.delete(key),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

describe('the web backend', () => {
  it('reads and writes text in the storage it is given', async () => {
    const storage = fakeStorage();
    const backend = webBackend(() => storage);
    expect(await backend.read('k')).toBeNull();
    await backend.write('k', 'text');
    expect(storage.items.get('k')).toBe('text');
    expect(await backend.read('k')).toBe('text');
    expect(backend.watch).toBeUndefined();
  });

  it('lists the keys under a prefix and removes a key', async () => {
    const storage = fakeStorage();
    const backend = webBackend(() => storage);
    await backend.write('j.1', 'one');
    await backend.write('j.2', 'two');
    await backend.write('other', 'three');
    expect([...(await backend.keys('j.'))].sort()).toEqual(['j.1', 'j.2']);
    await backend.remove('j.1');
    await backend.remove('never there');
    expect(await backend.keys('j.')).toEqual(['j.2']);
    expect(storage.items.has('other')).toBe(true);
  });

  it('stores the text before write returns, which is what lets the journal save an answer inside the tap', () => {
    const storage = fakeStorage();
    void webBackend(() => storage).write('k', 'text');
    expect(storage.items.get('k')).toBe('text');
  });

  it('rejects when the store is full', async () => {
    const backend = webBackend(() => ({ ...fakeStorage(), setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } }));
    await expect(backend.write('k', 'text')).rejects.toThrow('full');
  });

  it('rejects when the browser blocks storage itself', async () => {
    const backend = webBackend(() => { throw new DOMException('blocked', 'SecurityError'); });
    await expect(backend.read('k')).rejects.toThrow('blocked');
    await expect(backend.write('k', 'text')).rejects.toThrow('blocked');
    await expect(backend.keys('k')).rejects.toThrow('blocked');
    await expect(backend.remove('k')).rejects.toThrow('blocked');
  });

  it('reports another tab\'s write to its key, and a clear, and nothing else', () => {
    const target = new EventTarget();
    const backend = webBackend(fakeStorage, target as unknown as Window);
    let heard = 0;
    const stop = backend.watch?.('k', () => (heard += 1));
    const fire = (key: string | null) => target.dispatchEvent(Object.assign(new Event('storage'), { key }));
    fire('k');
    fire('other');
    fire(null);
    expect(heard).toBe(2);
    stop?.();
    fire('k');
    expect(heard).toBe(2);
  });

  it('hands over the text the other tab stored, and nothing for a clear', () => {
    const target = new EventTarget();
    const backend = webBackend(fakeStorage, target as unknown as Window);
    const texts: (string | null | undefined)[] = [];
    backend.watch?.('k', (text) => texts.push(text));
    const fire = (key: string | null, newValue: string | null) => target.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
    fire('k', 'their text');
    fire('k', null);
    fire(null, null);
    expect(texts).toEqual(['their text', null, undefined]);
  });
});

it.each([false, true])('checks the generation on a persisted pageshow without relying on accounts: %s', async (persisted) => {
  const { ERASE_KEY } = await import('../../src/core/storage');
  const { createStore } = await import('../../src/store/store');
  const storage = fakeStorage();
  const target = new EventTarget();
  let reloads = 0;
  const store = await createStore({ backend: webBackend(() => storage, target as unknown as Window), now: () => 0, onErase: () => { reloads++; } });
  storage.items.set(ERASE_KEY, JSON.stringify({ id: 'new' }));
  target.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reloads).toBe(persisted ? 1 : 0);
  if (persisted) expect(store.writable()).toBe(false);
});

it('reads the generation after a storage clear event and retires the page at once', async () => {
  const { ERASE_KEY } = await import('../../src/core/storage');
  const { createStore } = await import('../../src/store/store');
  const storage = fakeStorage();
  const target = new EventTarget();
  storage.items.set(ERASE_KEY, JSON.stringify({ id: 'current' }));
  let reloads = 0;
  const store = await createStore({ backend: webBackend(() => storage, target as unknown as Window), now: () => 0, onErase: () => { reloads++; } });
  store.rename('Learner');
  await store.settled();
  storage.items.clear();
  target.dispatchEvent(Object.assign(new Event('storage'), { key: null, newValue: null }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reloads).toBe(1);
  expect(store.carried()).toEqual([]);
  expect(storage.items.size).toBe(0);
});
