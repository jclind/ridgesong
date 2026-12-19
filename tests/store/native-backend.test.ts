import { describe, expect, it } from 'vitest';
import type { AppFiles } from '../../src/store/native-backend';
import { mirroredBackend } from '../../src/store/native-backend';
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

function fakeFiles(broken = false) {
  const files = new Map<string, string>();
  const fail = () => Promise.reject(new Error('disk'));
  const api: AppFiles = {
    read: (key) => (broken ? fail() : Promise.resolve(files.get(key) ?? null)),
    write: (key, text) => (broken ? fail() : (files.set(key, text), Promise.resolve())),
    keys: (prefix) => (broken ? fail() : Promise.resolve([...files.keys()].filter((key) => key.startsWith(prefix)))),
    remove: (key) => (broken ? fail() : (files.delete(key), Promise.resolve())),
  };
  return { files, api };
}

describe('the native backend', () => {
  it('stores the text in local storage before write returns, and copies it to a file', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    const backend = mirroredBackend(webBackend(() => storage), api);
    const writing = backend.write('k', 'one');
    expect(storage.items.get('k')).toBe('one');
    await writing;
    expect(files.get('k')).toBe('one');
  });

  it('reads a key local storage lost back from its file, and puts it back', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    files.set('k', 'kept');
    const backend = mirroredBackend(webBackend(() => storage), api);
    expect(await backend.read('k')).toBe('kept');
    expect(storage.items.get('k')).toBe('kept');
  });

  it('reads local storage first, since it always holds the newest text', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    storage.items.set('k', 'new');
    files.set('k', 'old');
    expect(await mirroredBackend(webBackend(() => storage), api).read('k')).toBe('new');
  });

  it('lists the keys of both, and removes from both', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    storage.items.set('j:1', 'a');
    files.set('j:1', 'a');
    files.set('j:2', 'b');
    files.set('x', 'c');
    const backend = mirroredBackend(webBackend(() => storage), api);
    expect([...(await backend.keys('j:'))].sort()).toEqual(['j:1', 'j:2']);
    await backend.remove('j:1');
    expect(storage.items.has('j:1')).toBe(false);
    expect(files.has('j:1')).toBe(false);
  });

  it('saves even when the files fail, and says so', async () => {
    const storage = fakeStorage();
    const { api } = fakeFiles(true);
    const failures: unknown[] = [];
    const backend = mirroredBackend(webBackend(() => storage), api, (error) => failures.push(error));
    await backend.write('k', 'one');
    expect(await backend.read('k')).toBe('one');
    expect(await backend.read('gone')).toBeNull();
    expect(await backend.keys('')).toEqual(['k']);
    expect(failures).toHaveLength(1);
  });

  it('rejects a write local storage refuses', async () => {
    const { api } = fakeFiles();
    const full = { ...fakeStorage(), setItem: () => { throw new Error('full'); } };
    await expect(mirroredBackend(webBackend(() => full), api).write('k', 'one')).rejects.toThrow('full');
  });
});
