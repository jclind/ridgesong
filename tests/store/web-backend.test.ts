import { describe, expect, it } from 'vitest';
import { webBackend } from '../../src/store/web-backend';

function fakeStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, text: string) => void items.set(key, text) };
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

  it('rejects when the store is full', async () => {
    const backend = webBackend(() => ({ getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } }));
    await expect(backend.write('k', 'text')).rejects.toThrow('full');
  });

  it('rejects when the browser blocks storage itself', async () => {
    const backend = webBackend(() => { throw new DOMException('blocked', 'SecurityError'); });
    await expect(backend.read('k')).rejects.toThrow('blocked');
    await expect(backend.write('k', 'text')).rejects.toThrow('blocked');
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
