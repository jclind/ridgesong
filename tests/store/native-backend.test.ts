import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import type { AppFiles } from '../../src/store/native-backend';
import { mirroredBackend, openMirror } from '../../src/store/native-backend';
import { createStore } from '../../src/store/store';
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

  it('confirms a save only once the file has it too, so the journal keeps the event', async () => {
    const storage = fakeStorage();
    const { api } = fakeFiles(true);
    const backend = mirroredBackend(webBackend(() => storage), api);
    await expect(backend.write('k', 'one')).rejects.toThrow('disk');
    // Local storage still has it, so the page reads what it saved.
    expect(await backend.read('k')).toBe('one');
  });

  it('refuses a read when local storage lost the key and the file is there but unreadable, so nothing is written over it', async () => {
    const storage = fakeStorage();
    const { api } = fakeFiles(true);
    await expect(mirroredBackend(webBackend(() => storage), api).read('k')).rejects.toThrow('disk');
  });

  it('hands the store a file that differs from local storage at open, inside the watch call', () => {
    const storage = fakeStorage();
    const { api } = fakeFiles();
    const heard: (string | null | undefined)[] = [];
    const backend = mirroredBackend(webBackend(() => storage), api, new Map([['k', 'newer']]));
    backend.watch?.('k', (text) => heard.push(text));
    expect(heard).toEqual(['newer']);
    backend.watch?.('other', (text) => heard.push(text));
    expect(heard).toEqual(['newer']);
  });

  it('rejects a write local storage refuses', async () => {
    const { api } = fakeFiles();
    const full = { ...fakeStorage(), setItem: () => { throw new Error('full'); } };
    await expect(mirroredBackend(webBackend(() => full), api).write('k', 'one')).rejects.toThrow('full');
  });

  it('keeps an event that reached the file when the app was killed before local storage was on disk', async () => {
    const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
    const answer = (correct: boolean): EventDraft => ({ type: 'answer', run, questionId: 'v1:spellChord:C:1', correct });
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    const now = () => Date.parse('2026-12-19T15:00:00Z');
    const first = await createStore({ backend: await openMirror(webBackend(() => storage), api), now, timeZone: 'America/New_York', locks: null });
    const one = first.record('theory', answer(false));
    await first.settled();
    const older = storage.items.get(STORAGE_KEY) ?? '';
    const two = first.record('theory', answer(true));
    await first.settled();
    // The kill: local storage comes back with the older text and no journal, and the file has the newer one.
    storage.items.clear();
    storage.items.set(STORAGE_KEY, older);
    expect(files.get(STORAGE_KEY)).not.toBe(older);
    const second = await createStore({ backend: await openMirror(webBackend(() => storage), api), now, timeZone: 'America/New_York', locks: null });
    await second.settled();
    expect(second.events('theory').map((event) => event.id).sort()).toEqual([one.id, two.id].sort());
    // And the file was not written over with the thinner text.
    const third = await createStore({ backend: await openMirror(webBackend(() => fakeStorage()), api), now, timeZone: 'America/New_York', locks: null });
    expect(third.events('theory')).toHaveLength(2);
  });
});
